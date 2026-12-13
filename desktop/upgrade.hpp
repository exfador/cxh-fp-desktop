#pragma once
#include "update.hpp"

namespace desktopUpgrade {
inline string normalized(string raw) {
  erase(raw, '\r');
  return raw;
}
inline string resource(int id) {
  auto h = FindResourceW(nullptr, MAKEINTRESOURCEW(id), RT_RCDATA);
  need(h != nullptr, "disk");
  auto n = SizeofResource(nullptr, h);
  auto data = static_cast<const char *>(LockResource(LoadResource(nullptr, h)));
  need(n > 0 && data, "disk");
  return string(data, n);
}
struct Module {
  fs::path file;
  int identifier;
  vector<string> known;
  string previous, replacement;
  bool existed;
};
inline void migrate(const fs::path &root) {
  if (!fs::is_regular_file("app/bootstrap.py") || !fs::is_regular_file("runtime/python311._pth"))
    return;
  vector<Module> files = {
      {"app/desktop_services.py", 111, {}},
      {"app/desktop_live.py", 112, {"220faa0770ca6baacce103cee30d87515400a2f85e4ad52726bf82ae5d140e43"}},
      {"app/bootstrap.py", 113, {"7848c1323a10991c6f801db1492f5578c7ac5e76144b5bc957418e284e8260bc"}},
      {root / "START.txt", 114, {"25a0106fe8d87d9872f109676cd4b810ae40894e08f0b86b3a63b8919795f8de",
                                 "8ce0911cb74756564e6f014ca0e8ca077bcfc0b451eb5fd7a499fba89cf0282b"}},
  };
  vector<Module *> changes;
  for (auto &file : files) {
    file.existed = fs::exists(file.file);
    file.previous = readFile(file.file, 512 * 1024);
    file.replacement = resource(file.identifier);
    auto old = normalized(file.previous);
    if (old == normalized(file.replacement)) continue;
    if (file.existed) {
      auto hash = desktopRelease::digest(old);
      bool known = false;
      for (const auto &s : file.known)
        if (hash == desktopRelease::decode(s, 32)) known = true;
      if (!known && file.identifier == 114) continue;
      need(known, "conflict");
    }
    changes.push_back(&file);
  }
  size_t written = 0;
  try {
    for (auto file : changes) {
      need(file->existed == fs::exists(file->file) && file->previous == readFile(file->file), "conflict");
      save(file->file, file->replacement, file->existed);
      ++written;
      need(readFile(file->file) == file->replacement, "disk");
    }
  } catch (...) {
    while (written) {
      auto file = changes[--written];
      if (readFile(file->file) != file->replacement) continue;
      if (file->existed) save(file->file, file->previous);
      else fs::remove(file->file);
    }
    throw;
  }
}
}
