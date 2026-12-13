#pragma once
#include "store.hpp"
#include <wincrypt.h>

struct SalesArchive {
  long long seller = 0;
  J rows = J::array();
  map<string, size_t> index;
  string cursor, resume;
  std::set<string> visited, pendingPaid;
  size_t priorCount = 0;
  bool reachedHistory = false;
  bool complete = false, checkingHead = false, persisted = true;
  size_t dirty = 0;
  long long synced = 0;
  fs::path file() const {
    return fs::path("storage/cache") / ("desktop-sales-" + to_string(seller) + ".bin");
  }
  static string protect(string &input, bool encrypt) {
    DATA_BLOB data{DWORD(input.size()), reinterpret_cast<BYTE *>(input.data())}, out{};
    BOOL ok = encrypt
        ? CryptProtectData(&data, L"CXH FP", nullptr, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN, &out)
        : CryptUnprotectData(&data, nullptr, nullptr, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN, &out);
    need(ok, "disk");
    unique_ptr<BYTE, decltype(&LocalFree)> buffer(out.pbData, LocalFree);
    return string(reinterpret_cast<char *>(buffer.get()), out.cbData);
  }
  void flush() noexcept {
    if (!dirty || !seller) return;
    try {
      J snapshot = {{"seller", seller}, {"cursor", resume}, {"synced", synced},
                    {"complete", complete}, {"version", 1}};
      snapshot["rows"] = rows;
      auto bytes = J::to_cbor(snapshot);
      string raw(bytes.begin(), bytes.end());
      need(raw.size() < 64 * 1024 * 1024, "large");
      save(file(), protect(raw, true));
      dirty = 0;
      persisted = true;
    } catch (...) {
      persisted = false;
    }
  }
  void open(long long id) {
    if (id == seller) return;
    flush();
    *this = SalesArchive{};
    seller = id;
    try {
      auto bytes = readFile(file(), 65 * 1024 * 1024);
      if (bytes.empty()) return;
      auto snapshot = J::from_cbor(protect(bytes, false));
      need(snapshot.at("version") == 1 && snapshot.at("seller") == id &&
           snapshot.at("rows").is_array(), "format");
      complete = snapshot.at("complete");
      resume = snapshot.at("cursor");
      synced = snapshot.at("synced");
      rows = move(snapshot.at("rows"));
      for (size_t i = 0; i < rows.size(); ++i)
        index.emplace(rows[i].at("id").get<string>(), i);
    } catch (...) {
      *this = SalesArchive{};
      seller = id;
    }
  }
  J chunk(size_t start) const {
    need(start <= rows.size());
    auto end = min(start + 400, rows.size());
    return {{"rows", J(rows.begin() + start, rows.begin() + end)},
            {"next", end < rows.size() ? end : 0}, {"synced", synced},
            {"complete", complete}};
  }
  void begin(bool full) {
    visited.clear();
    cursor.clear();
    checkingHead = !full && !index.empty() && (complete || !resume.empty());
    priorCount = rows.size();
    reachedHistory = false;
    pendingPaid.clear();
    if (checkingHead && complete)
      for (const auto &row : rows)
        if (row.at("status") == "PAID")
          pendingPaid.insert(row.at("id").get<string>());
  }
  void merge(const J &page, string next) {
    need(next.size() <= 128 && (next.empty() || (!page.empty() && !visited.contains(next))), "incomplete");
    need(!page.empty() || !cursor.empty() || index.empty(), "incomplete");
    for (auto &row : page) {
      auto id = row.at("id").get<string>();
      auto [it, fresh] = index.emplace(id, rows.size());
      if (fresh)
        rows.push_back(row);
      else {
        if (it->second < priorCount) reachedHistory = true;
        pendingPaid.erase(id);
        rows[it->second] = row;
      }
    }
    if (!next.empty()) visited.insert(next);
    if (checkingHead && reachedHistory && pendingPaid.empty()) {
      checkingHead = false;
      if (!next.empty()) next = complete ? "" : resume;
    }
    if (next.empty()) checkingHead = false;
    cursor = next;
    if (!checkingHead) {
      resume = cursor;
      complete = cursor.empty();
      synced = duration_cast<seconds>(system_clock::now().time_since_epoch()).count();
      ++dirty;
      if (complete || dirty >= 5 || rows.size() == page.size()) flush();
    }
  }
};
