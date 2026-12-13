#pragma once
#include <windows.h>

#include <algorithm>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <future>
#include <json.hpp>
#include <map>
#include <optional>
#include <regex>
#include <set>
#include <shellapi.h>
#include <sstream>
#include <thread>
#include <vector>

namespace fs = std::filesystem;
using J = nlohmann::json;
using namespace std;
using namespace std::chrono;
struct Error {
  string key;
};
inline void need(bool ok, string key = "invalid") {
  if (!ok)
    throw Error{key};
}
inline wstring wide(string_view s) {
  int n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s.data(),
                              int(s.size()), nullptr, 0);
  need(n || s.empty(), "format");
  wstring r(n, 0);
  if (n)
    MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), r.data(), n);
  return r;
}
inline string utf(wstring_view s) {
  int n = WideCharToMultiByte(CP_UTF8, 0, s.data(), int(s.size()), nullptr, 0,
                              nullptr, nullptr);
  string r(n, 0);
  if (n)
    WideCharToMultiByte(CP_UTF8, 0, s.data(), int(s.size()), r.data(), n,
                        nullptr, nullptr);
  return r;
}
inline string trim(string s) {
  auto a = s.find_first_not_of(" \t\r\n");
  return a == string::npos ? ""
                           : s.substr(a, s.find_last_not_of(" \t\r\n") - a + 1);
}
inline string lower(string s) {
  auto w = wide(s);
  CharLowerBuffW(w.data(), DWORD(w.size()));
  return utf(w);
}
inline void local(const fs::path &p) {
  for (auto part = p; !part.empty() && part != part.root_path();
       part = part.parent_path()) {
    auto attr = GetFileAttributesW(part.c_str());
    need(attr == INVALID_FILE_ATTRIBUTES ||
             !(attr & FILE_ATTRIBUTE_REPARSE_POINT),
         "path");
  }
}
inline string readFile(const fs::path &p, size_t limit = 8 * 1024 * 1024,
                       bool tail = false) {
  local(p);
  if (!fs::exists(p))
    return {};
  auto size = fs::file_size(p);
  need(tail || size <= limit, "large");
  ifstream f(p, ios::binary);
  need(f.good(), "disk");
  if (size > limit)
    f.seekg(size - limit);
  string data(min<uintmax_t>(size, limit), '\0');
  f.read(data.data(), streamsize(data.size()));
  data.resize(f.gcount());
  if (size > limit)
    data.erase(0, data.find('\n') + 1);
  if (data.starts_with("\xEF\xBB\xBF"))
    data.erase(0, 3);
  return data;
}
inline void save(const fs::path &p, const string &s, bool replace = true) {
  local(p);
  fs::create_directories(p.parent_path());
  fs::path tmp = p;
  tmp += L".cxh-" + to_wstring(GetCurrentProcessId()) + L"-" +
         to_wstring(GetTickCount64());
  HANDLE h = CreateFileW(tmp.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW,
                         FILE_ATTRIBUTE_NORMAL, nullptr);
  need(h != INVALID_HANDLE_VALUE, "disk");
  DWORD n = 0;
  bool ok = WriteFile(h, s.data(), DWORD(s.size()), &n, nullptr) &&
            n == s.size() && FlushFileBuffers(h);
  CloseHandle(h);
  if (!ok || !MoveFileExW(tmp.c_str(), p.c_str(),
                          MOVEFILE_WRITE_THROUGH |
                              (replace ? MOVEFILE_REPLACE_EXISTING : 0))) {
    DeleteFileW(tmp.c_str());
    throw Error{"disk"};
  }
}
inline J objectFile(const fs::path &p) {
  if (!fs::exists(p))
    return J::object();
  auto j = J::parse(readFile(p), nullptr, false);
  need(j.is_object(), "config");
  return j;
}
inline string stamp(const fs::path &p) {
  local(p);
  if (!fs::exists(p))
    return "-";
  return to_string(
             (long long)fs::last_write_time(p).time_since_epoch().count()) +
         "." + to_string(fs::file_size(p));
}
inline double secondsOf(const fs::path &p) {
  return duration<double>(chrono::file_clock::to_sys(fs::last_write_time(p))
                              .time_since_epoch())
      .count();
}
inline vector<string> lines(const string &s) {
  istringstream input(s);
  vector<string> v;
  string line;
  while (getline(input, line)) {
    if (!line.empty() && line.back() == '\r')
      line.pop_back();
    v.push_back(line);
  }
  return v;
}
struct Ini {
  fs::path path;
  vector<string> raw, sections;
  map<pair<string, string>, pair<size_t, size_t>> ranges;
  explicit Ini(fs::path p) : path(p), raw(lines(readFile(p))) { parse(); }
  void parse() {
    string sec, key;
    sections.clear();
    ranges.clear();
    for (size_t i = 0; i < raw.size(); ++i) {
      auto s = trim(raw[i]);
      if (s.empty() || s[0] == '#' || s[0] == ';')
        continue;
      if (isspace((unsigned char)raw[i][0]) && !key.empty()) {
        ranges[{sec, key}].second = i + 1;
        continue;
      }
      if (s[0] == '[' && s.back() == ']') {
        sec = s.substr(1, s.size() - 2);
        key.clear();
        need(find(sections.begin(), sections.end(), sec) == sections.end(),
             "config");
        sections.push_back(sec);
        continue;
      }
      auto pos = s.find(':');
      need(pos != string::npos && !sec.empty(), "config");
      key = trim(s.substr(0, pos));
      need(!key.empty() && !ranges.count({sec, key}), "config");
      ranges[{sec, key}] = {i, i + 1};
    }
  }
  string get(string sec, string key, string def = "") const {
    auto it = ranges.find({sec, key});
    if (it == ranges.end())
      return def;
    auto [a, b] = it->second;
    auto val = trim(raw[a].substr(raw[a].find(':') + 1));
    for (++a; a < b; ++a)
      val += "\n" + trim(raw[a]);
    return val;
  }
  bool has(const string &name) const {
    return find(sections.begin(), sections.end(), name) != sections.end();
  }
  void setField(string sec, string key, string val) {
    if (!has(sec)) {
      raw.push_back("");
      raw.push_back("[" + sec + "]");
      parse();
    }
    auto it = ranges.find({sec, key});
    size_t pos = raw.size();
    if (it != ranges.end()) {
      auto [a, b] = it->second;
      pos = a;
      raw.erase(raw.begin() + a, raw.begin() + b);
    } else {
      for (size_t i = 0; i < raw.size(); ++i)
        if (trim(raw[i]) == "[" + sec + "]") {
          pos = i + 1;
          break;
        }
    }
    if (!val.empty()) {
      auto values = lines(val);
      for (size_t i = 0; i < values.size(); ++i)
        values[i] = (i ? "\t" : key + ": ") + values[i];
      raw.insert(raw.begin() + pos, values.begin(), values.end());
    }
    parse();
  }
  string serialize() const {
    string text;
    for (auto &ln : raw)
      text += ln + "\n";
    return text;
  }
  void commit() const { save(path, serialize()); }
};

inline const fs::path mainCfg = L"configs/_main.cfg",
                      arCfg = L"configs/auto_response.cfg",
                      adCfg = L"configs/auto_delivery.cfg",
                      prefs = L"storage/desktop.json",
                      stockDir = L"storage/products",
                      disabled = L"storage/cache/disabled_plugins.json";
inline const map<string, string> flags = {
    {"autoRaise", "FunPay"},        {"autoDelivery", "FunPay"},
    {"autoResponse", "FunPay"},     {"autoRestore", "FunPay"},
    {"autoDisable", "FunPay"},      {"multiDelivery", "FunPay"},
    {"sendGreetings", "Greetings"}, {"requestReview", "OrderConfirm"}};
inline vector<fs::path> paths(const fs::path &dir, const wstring &suffix) {
  vector<fs::path> all;
  local(dir);
  if (!fs::exists(dir))
    return all;
  for (const auto &e : fs::directory_iterator(dir)) {
    if (e.is_regular_file() && e.path().extension() == suffix) {
      local(e.path());
      all.push_back(e.path());
    }
  }
  sort(all.begin(), all.end());
  return all;
}
inline string editVersion(const fs::path &path) {
  string version = stamp(path);
  if (path == disabled)
    for (auto &p : paths("plugins", L".py"))
      version += utf(p.wstring()) + stamp(p);
  return to_string(hash<string>{}(version));
}
inline string revision() {
  string s;
  for (auto &p : {mainCfg, arCfg, adCfg, prefs, disabled})
    s += stamp(p);
  for (auto &p : paths(stockDir, L".txt"))
    s += utf(p.wstring()) + stamp(p);
  for (auto &p : paths("plugins", L".py"))
    s += utf(p.wstring()) + stamp(p);
  return to_string(hash<string>{}(s));
}
inline J inventory() {
  J rows = J::array();
  for (auto &p : paths(stockDir, L".txt")) {
    auto version = editVersion(p);
    ifstream f(p, ios::binary);
    need(f.good(), "stock");
    size_t count = 0;
    string row;
    while (getline(f, row))
      if (!row.empty() && row != "\r")
        ++count;
    need(!f.bad(), "stock");
    rows.push_back({{"name", utf(p.filename().wstring())},
                    {"count", count},
                    {"version", version}});
  }
  return rows;
}
inline J orderRows() {
  J out = J::array();
  fs::path dir = "storage/core/orders";
  local(dir);
  if (!fs::exists(dir))
    return out;
  using Entry = pair<fs::file_time_type, fs::path>;
  vector<Entry> list;
  for (auto &e : fs::directory_iterator(dir)) {
    if (!e.is_directory() ||
        !regex_match(utf(e.path().filename().wstring()), regex("[0-9]+")))
      continue;
    for (auto &p : paths(e.path(), L".json"))
      list.emplace_back(fs::last_write_time(p), p);
  }
  auto n = min<size_t>(list.size(), 200);
  partial_sort(list.begin(), list.begin() + n, list.end(), greater<Entry>());
  for (size_t i = 0; i < n; ++i) {
    auto &p = list[i].second;
    J r = objectFile(p);
    J steps = J::array();
    for (const auto &h : r.value("history", J::array()))
      steps.push_back({{"at", h.at("at")}, {"state", h.at("state")}});
    out.push_back({{"id", r.at("id")},
                   {"seller", utf(p.parent_path().filename().wstring())},
                   {"status", r.value("status", "")},
                   {"native", r.value("native", "")},
                   {"updated", r.at("updated")},
                   {"history", steps}});
  }
  return out;
}
inline J logRows() {
  J out = J::array();
  auto items = lines(readFile("logs/log.log", 128 * 1024, true));
  static const regex hidden(
      "token|cookie|secret|password|golden_key|authorization|proxy|[0-9]{5,}:["
      "A-Za-z0-9_-]{20,}|https?://|[{}]",
      regex::icase);
  for (auto it = items.rbegin(); it != items.rend() && out.size() < 150; ++it) {
    auto &a = *it;
    auto b = a.find(" | ");
    if (b == string::npos)
      continue;
    auto c = a.find(" | ", b + 3);
    if (c == string::npos)
      continue;
    auto d = a.find(" | ", c + 3);
    if (d == string::npos)
      continue;
    string level = trim(a.substr(b + 3, c - b - 3));
    if (level != "INFO" && level != "ERROR" && level != "WARNING" &&
        level != "CRITICAL")
      continue;
    auto text = a.substr(d + 3);
    if (text.size() > 1500 || regex_search(text, hidden))
      continue;
    out.push_back(J::array({a.substr(0, 19), level, text}));
  }
  return out;
}
inline J disabledIds() {
  if (!fs::exists(disabled))
    return J::array();
  auto off = J::parse(readFile(disabled), nullptr, false);
  need(off.is_array(), "config");
  return off;
}
inline J plugins() {
  auto off = disabledIds();
  J out = J::array();
  static const regex field(
      R"rx(^(NAME|UUID|VERSION)\s*=\s*['"]([^'"]{1,100})['"]\s*$)rx");
  static const regex validId(
      "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}");
  for (auto &p : paths("plugins", L".py")) {
    if (p.filename() == "__init__.py")
      continue;
    map<string, string> values;
    bool ignore = false;
    ifstream f(p);
    string line;
    for (int i = 0; i < 250 && getline(f, line); i++) {
      if (!i && line.starts_with("#") && line.find("noplug") != string::npos) {
        ignore = true;
        break;
      }
      smatch m;
      if (line.size() < 500 && regex_match(line, m, field))
        values[m[1]] = m[2];
    }
    if (ignore)
      continue;
    string uid = values["UUID"];
    if (!regex_match(uid, validId))
      uid = "";
    out.push_back(
        {{"title",
          values.count("NAME") ? values["NAME"] : utf(p.stem().wstring())},
         {"file", utf(p.filename().wstring())},
         {"version", values["VERSION"]},
         {"uid", uid},
         {"enabled", find(off.begin(), off.end(), uid) == off.end()}});
  }
  return out;
}
inline J rules(bool delivery) {
  Ini cfg(delivery ? adCfg : arCfg);
  J rows = J::array();
  for (auto &name : cfg.sections)
    rows.push_back(
        {{"name", name},
         {"text", cfg.get(name, "response")},
         {"file", cfg.get(name, "productsFileName")},
         {"enabled", delivery ? cfg.get(name, "disable") != "1"
                              : cfg.get(name, "enabled", "1") == "1"}});
  return rows;
}
inline string field(const J &data, const string &key, size_t max = 120) {
  string s = trim(data.at(key).get<string>());
  need(!s.empty() && wide(s).size() <= max && s.find('\0') == string::npos,
       "invalid");
  return s;
}
inline fs::path stockPath(const J &d) {
  auto name = field(d, "name", 90);
  if (!d.at("edit").get<bool>()) {
    if (lower(name).ends_with(".txt"))
      name.resize(name.size() - 4);
    need(!name.empty() && name.back() != ' ' && name.find('.') == string::npos,
         "filename");
    name += ".txt";
  }
  auto w = wide(name);
  need(w.find_first_of(L"<>:\"/\\|?*\r\n\t") == wstring::npos &&
           lower(name).ends_with(".txt") &&
           !regex_search(name, regex("^(con|prn|aux|nul|com[0-9]|lpt[0-9])\\.",
                                     regex::icase)),
       "filename");
  auto p = stockDir / w;
  local(p);
  return p;
}
inline string stockAdditions(const J &d, string old) {
  set<string> used;
  for (auto &s : lines(old))
    used.insert(trim(s));
  int count = 0;
  for (auto s : lines(field(d, "text", 250000))) {
    s = trim(s);
    if (s.empty())
      continue;
    need(wide(s).size() <= 3000);
    need(used.insert(s).second, "duplicate");
    if (!old.empty() && old.back() != '\n')
      old += '\n';
    old += s;
    ++count;
  }
  need(count > 0);
  return old;
}
inline string proposedRule(const J &d, bool delivery) {
  Ini cfg(delivery ? adCfg : arCfg);
  auto name = field(d, "name");
  bool edit = d.at("edit").get<bool>();
  if (!edit && !delivery)
    name = lower(name);
  need(name != "DEFAULT" && name.find_first_of("[]\r\n") == string::npos &&
           (edit || name.find('|') == string::npos),
       "name");
  need(cfg.has(name) == edit, "exists");
  if (!delivery && !edit)
    for (auto &section : cfg.sections) {
      istringstream parts(section);
      string sub;
      while (getline(parts, sub, '|'))
        need(trim(sub) != name, "exists");
    }
  auto text = field(d, "text", 3000);
  for (auto &ln : lines(text)) {
    auto clean = trim(ln);
    need(clean.empty() || (clean[0] != '#' && clean[0] != ';'), "format");
  }
  bool enabled = d.at("enabled").get<bool>();
  cfg.setField(name, "response", text);
  if (delivery) {
    auto file = d.at("file").get<string>();
    need(file.empty() == (text.find("$product") == string::npos), "product");
    if (!file.empty()) {
      auto list = paths(stockDir, L".txt");
      need(any_of(list.begin(), list.end(),
                  [&](auto &p) { return utf(p.filename().wstring()) == file; }),
           "stock");
    }
    cfg.setField(name, "productsFileName", file);
    cfg.setField(name, "disable", enabled ? "0" : "1");
  } else
    cfg.setField(name, "enabled", enabled ? "1" : "0");
  return cfg.serialize();
}
