#pragma once
#include "store.hpp"

namespace startup {
inline constexpr wchar_t key[] = L"Software\\Microsoft\\Windows\\CurrentVersion\\Run";
inline constexpr wchar_t title[] = L"COXERHUB CXH FP";
inline wstring command() {
  wchar_t file[32768]{};
  auto n = GetModuleFileNameW(nullptr, file, size(file));
  need(n && n < size(file), "disk");
  return L"\"" + wstring(file) + L"\" --tray";
}
inline bool enabled() {
  if (fs::exists("run/qa-only.marker"))
    return fs::exists("run/qa-startup.marker");
  wchar_t value[1024]{};
  DWORD bytes = sizeof(value);
  return RegGetValueW(HKEY_CURRENT_USER, key, title, RRF_RT_REG_SZ,
                      nullptr, value, &bytes) == ERROR_SUCCESS && command() == value;
}
inline void setLogin(bool on) {
  if (on == enabled()) return;
  if (fs::exists("run/qa-only.marker")) {
    if (on) save("run/qa-startup.marker", "on");
    else fs::remove("run/qa-startup.marker");
    return;
  }
  const auto value = command();
  need(value.size() < 260, "startup");
  DWORD type = 0, bytes = 0;
  auto exists = RegGetValueW(HKEY_CURRENT_USER, key, title, RRF_RT_ANY, &type,
                             nullptr, &bytes);
  if (on) {
    need(exists == ERROR_FILE_NOT_FOUND, "startup");
    need(RegSetKeyValueW(HKEY_CURRENT_USER, key, title, REG_SZ, value.c_str(),
                         DWORD((value.size()+1) * sizeof(wchar_t))) == ERROR_SUCCESS,
         "startup");
  } else {
    need(RegDeleteKeyValueW(HKEY_CURRENT_USER, key, title) == ERROR_SUCCESS, "startup");
  }
  need(enabled() == on, "startup");
}
}

namespace network {
inline const fs::path pool = "storage/cache/proxy_dict.json";
inline string endpoint(const string &url) {
  if (url.empty() || url.size() > 1024) return "";
  static const regex form(R"(^((http|https|socks5|socks5h)://)?(?:[^:@\s/#?\\]+:[^:@\s/#?\\]+@)?([0-9]{1,3}(?:\.[0-9]{1,3}){3}):([0-9]{1,5})$)");
  smatch m;
  if (!regex_match(url, m, form)) return "";
  int port = stoi(m[4].str());
  if (!port || port > 65535) return "";
  istringstream ip(m[3].str());
  string part;
  while (getline(ip, part, '.')) if (stoi(part)>255) return "";
  return (m[2].matched ? m[2].str() : "http") + "://" + m[3].str() + ":" + m[4].str();
}
inline string section(const J &d) {
  auto service = d.at("service").get<string>();
  need(service == "shop" || service == "telegram");
  return service == "shop" ? "Proxy" : "Telegram";
}
inline string value(const J &d) {
  auto sec = section(d);
  auto source = d.value("source", "new");
  string address;
  if (source == "direct") return "";
  if (source == "current") address = Ini(mainCfg).get(sec,"proxy");
  else if (source == "new") address = trim(field(d,"address",1024));
  else {
    need(regex_match(source,regex("[0-9]{1,12}")), "invalid");
    auto saved = objectFile(pool);
    need(saved.contains(source) && d.value("poolVersion","") == stamp(pool), "conflict");
    address = saved.at(source).get<string>();
  }
  need(!endpoint(address).empty(), "proxyFormat");
  return address.find("://") == string::npos ? "http://" + address : address;
}
inline J view(const Ini &cfg) {
  auto shop = cfg.get("Proxy","proxy");
  auto tg = cfg.get("Telegram","proxy");
  J saved = J::array();
  string version;
  try {
    version = stamp(pool);
    auto list = objectFile(pool);
    for (const auto &[id,val]: list.items()) {
      if (!val.is_string() || !regex_match(id,regex("[0-9]{1,12}"))) continue;
      auto name = endpoint(val.get<string>());
      if (!name.empty()) saved.push_back({{"id",id},{"name",name}});
      if (saved.size() == 100) break;
    }
  } catch (...) {}
  return {{"shop",endpoint(shop)}, {"shopActive",cfg.get("Proxy","enable") == "1" && !shop.empty()},
          {"check",cfg.get("Proxy","check") == "1"}, {"telegram",endpoint(tg)},
          {"telegramActive",!tg.empty()}, {"saved",move(saved)}, {"poolVersion",version}};
}
inline void write(const string &sec, const string &address, bool check) {
  Ini cfg(mainCfg);
  need(cfg.has(sec),"config");
  cfg.setField(sec,"proxy",address.empty() ? " " : address);
  if (sec=="Proxy") {
    cfg.setField(sec,"enable",address.empty() ? "0":"1");
    cfg.setField(sec,"check",check && !address.empty() ? "1":"0");
  }
  cfg.commit();
}
}

namespace messageSettings {
inline const map<string, vector<string>> options = {
  {"Greetings", {"onlyNewChats","ignoreSystemMessages","greetingsCooldown","greetingsText"}},
  {"OrderConfirm", {"sendReply","replyText"}},
  {"ReviewReply", {"star1Reply","star1ReplyText","star2Reply","star2ReplyText",
                    "star3Reply","star3ReplyText","star4Reply","star4ReplyText",
                    "star5Reply","star5ReplyText"}}
};
inline J view(const Ini &cfg) {
  J result = J::object();
  for (const auto &[section,keys] : options)
    for (const auto &key : keys) result[key] = cfg.get(section,key);
  return result;
}
inline J validated(const J &data) {
  const auto section = field(data,"section");
  need(options.contains(section));
  const auto &fields=data.at("values");
  need(fields.is_object() && !fields.empty());
  const auto &allowed=options.at(section);
  J result = J::object();
  for(const auto &[key,val]: fields.items()){
    need(find(allowed.begin(),allowed.end(),key)!=allowed.end() && val.is_string());
    string value = trim(val.get<string>());
    need(value.size() <= 12000 && value.find('\0')==string::npos && value.find('\r')==string::npos);
    if (key=="greetingsCooldown") {
      need(regex_match(value,regex("[0-9]{1,5}(\\.[0-9]{1,6})?")));
    } else if (key.ends_with("Text")) {
      need(!value.empty() && value.find("\n[")==string::npos);
    } else need(value=="0" || value=="1");
    result[key]=value;
  }
  return result;
}
}
