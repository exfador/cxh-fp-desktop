#pragma once
#include "store.hpp"
#include "version.hpp"
#include <array>
#include <bcrypt.h>
#include <winhttp.h>

namespace desktopRelease {
using Bytes = vector<unsigned char>;
constexpr auto completed = WM_APP + 108;
constexpr auto schedule = 703;
constexpr DWORD interval = 6 * 60 * 60 * 1000;
constexpr size_t limit = 32 * 1024 * 1024;
constexpr auto payload = L"CXH FP.pending";
constexpr auto metadata = L"CXH FP.manifest";
constexpr auto appName = L"CXH FP.exe";
constexpr auto helper = L"CXH FP Updater.exe";
constexpr auto setting = "storage/desktop-update.json";

inline array<int, 3> parts(const string &s) {
  smatch m;
  static const regex pattern(
      R"((0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5}))");
  need(s.size() <= 20 && regex_match(s, m, pattern), "signature");
  return {stoi(m[1]), stoi(m[2]), stoi(m[3])};
}
inline Bytes decode(const string &s, size_t count) {
  need(s.size() == count * 2, "signature");
  auto digit = [](char c) -> unsigned {
    if (c >= '0' && c <= '9')
      return c - '0';
    if (c >= 'a' && c <= 'f')
      return c - 'a' + 10;
    throw Error{"signature"};
  };
  Bytes out(count);
  for (size_t i = 0; i < count; i++)
    out[i] = digit(s[2 * i]) * 16 + digit(s[2 * i + 1]);
  return out;
}
inline Bytes digest(string_view raw) {
  BCRYPT_ALG_HANDLE alg = nullptr;
  need(BCryptOpenAlgorithmProvider(&alg, BCRYPT_SHA256_ALGORITHM, nullptr, 0) ==
           0,
       "signature");
  Bytes out(32);
  auto result = BCryptHash(alg, nullptr, 0, (PUCHAR)raw.data(),
                           ULONG(raw.size()), out.data(), 32);
  BCryptCloseAlgorithmProvider(alg, 0);
  need(result == 0, "signature");
  return out;
}
struct Release {
  string number;
  size_t size;
  Bytes hash;
  explicit Release(const string &body) {
    auto j = J::parse(body, nullptr, false);
    need(j.is_object() && j.size() == 4 && j.contains("size") &&
             j.at("size").is_number_unsigned(),
         "signature");
    number = j.value("version", "");
    parts(number);
    size = j.at("size").get<size_t>();
    need(size > 1024 && size <= limit, "signature");
    auto hex = j.value("sha256", "");
    hash = decode(hex, 32);
    auto sig = decode(j.value("signature", ""), 64);
    auto keyBytes = decode(publicKey, 72);
    auto message = digest("cxh-fp-desktop/win-x64/v1|" + number + "|" +
                          to_string(size) + "|" + hex);
    BCRYPT_ALG_HANDLE alg = nullptr;
    BCRYPT_KEY_HANDLE key = nullptr;
    need(BCryptOpenAlgorithmProvider(&alg, BCRYPT_ECDSA_P256_ALGORITHM, nullptr,
                                     0) == 0,
         "signature");
    auto ok =
        BCryptImportKeyPair(alg, nullptr, BCRYPT_ECCPUBLIC_BLOB, &key,
                            keyBytes.data(), ULONG(keyBytes.size()), 0) == 0 &&
        BCryptVerifySignature(key, nullptr, message.data(),
                              ULONG(message.size()), sig.data(),
                              ULONG(sig.size()), 0) == 0;
    if (key)
      BCryptDestroyKey(key);
    BCryptCloseAlgorithmProvider(alg, 0);
    need(ok, "signature");
  }
  bool newer() const { return parts(number) > parts(version); }
  void verify(const string &data) const {
    need(data.size() == size && data.starts_with("MZ") && digest(data) == hash,
         "signature");
  }
};
struct Internet {
  HINTERNET handle;
  explicit Internet(HINTERNET h) : handle(h) {
    need(handle != nullptr, "offline");
  }
  ~Internet() { WinHttpCloseHandle(handle); }
  Internet(const Internet &) = delete;
};
inline string fetch(const wstring &path, size_t maximum, stop_token stop) {
  Internet session(WinHttpOpen(
      L"CXH-FP-Desktop/Windows", WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
      WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0));
  WinHttpSetTimeouts(session.handle, 4000, 5000, 6000, 10000);
  Internet conn(WinHttpConnect(session.handle, L"github.com",
                               INTERNET_DEFAULT_HTTPS_PORT, 0));
  Internet request(
      WinHttpOpenRequest(conn.handle, L"GET", path.c_str(), nullptr,
                         WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES,
                         WINHTTP_FLAG_SECURE | WINHTTP_FLAG_REFRESH));
  DWORD redirects = WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP;
  DWORD disable = WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_AUTHENTICATION;
  auto h = request.handle;
  need(WinHttpSetOption(h, WINHTTP_OPTION_REDIRECT_POLICY, &redirects,
                        sizeof(redirects)) &&
           WinHttpSetOption(h, WINHTTP_OPTION_DISABLE_FEATURE, &disable,
                            sizeof(disable)) &&
           WinHttpSendRequest(h, L"Cache-Control: no-cache\r\n", DWORD(-1),
                              nullptr, 0, 0, 0) &&
           !stop.stop_requested() && WinHttpReceiveResponse(h, nullptr),
       "offline");
  DWORD status = 0, bytes = sizeof(status);
  need(WinHttpQueryHeaders(
           h, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
           WINHTTP_HEADER_NAME_BY_INDEX, &status, &bytes,
           WINHTTP_NO_HEADER_INDEX) &&
           status == 200,
       "offline");
  string data;
  auto deadline = steady_clock::now() + seconds(90);
  while (true) {
    char buffer[32768];
    DWORD n = 0;
    need(!stop.stop_requested() && steady_clock::now() < deadline &&
             WinHttpReadData(h, buffer, sizeof(buffer), &n),
         "offline");
    if (!n)
      break;
    need(data.size() + n <= maximum, "signature");
    data.append(buffer, n);
  }
  return data;
}
inline bool launch(const fs::path &program, const wstring &args) {
  auto line = L"\"" + program.wstring() + L"\" " + args;
  STARTUPINFOW si{};
  si.cb = sizeof(si);
  PROCESS_INFORMATION process{};
  if (!CreateProcessW(program.c_str(), line.data(), nullptr, nullptr, FALSE, 0,
                      nullptr, program.parent_path().c_str(), &si, &process))
    return false;
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  return true;
}
inline string staged(const fs::path &root) {
  Release candidate(readFile(root / metadata, 4096));
  need(candidate.newer(), "signature");
  auto content = readFile(root / payload, limit);
  candidate.verify(content);
  return content;
}
inline void discard(const fs::path &root) {
  DeleteFileW((root / payload).c_str());
  DeleteFileW((root / metadata).c_str());
}
inline int install(const fs::path &root, wstring args) {
  wsmatch match;
  if (!regex_match(args, match,
                   wregex(L"--apply-(exit|restart) ([0-9]{1,10})")))
    return 2;
  bool restart = match[1].str() == L"restart";
  auto app = root / appName;
  auto previous = root / L"CXH FP.previous";
  auto replacement = root / L"CXH FP.replacement";
  HANDLE gate = INVALID_HANDLE_VALUE;
  try {
    auto parent = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION,
                              FALSE, stoul(match[2].str()));
    if (parent) {
      wchar_t name[32768]{};
      DWORD len = 32768;
      const bool same = QueryFullProcessImageNameW(parent, 0, name, &len) &&
                        _wcsicmp(app.c_str(), name) == 0;
      const bool valid = WaitForSingleObject(parent, same ? 60000 : 1500) == WAIT_OBJECT_0;
      CloseHandle(parent);
      if (!valid)
        return 3;
    }
    local(root);
    for (int i = 0; i < 30; i++) {
      gate = CreateFileW((root / L"Core/run/desktop.lock").c_str(), GENERIC_WRITE,
                       0, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
      if (gate != INVALID_HANDLE_VALUE || GetLastError() != ERROR_SHARING_VIOLATION)
        break;
      Sleep(100);
    }
    if (gate == INVALID_HANDLE_VALUE)
      return 4;
    local(app);
    local(previous);
    need(digest(readFile(app, limit)) == digest(readFile(root / helper, limit)),
         "signature");
    save(replacement, staged(root));
    bool replaced = false;
    for (int i = 0; i < 30 && !replaced; i++) {
      replaced = ReplaceFileW(app.c_str(), replacement.c_str(),
                              previous.c_str(), 0, nullptr, nullptr);
      if (!replaced)
        Sleep(100);
    }
    need(replaced, "disk");
    discard(root);
    DeleteFileW((root / L"Core/run/desktop-update.failed").c_str());
    CloseHandle(gate);
    gate = INVALID_HANDLE_VALUE;
    if (restart && !launch(app, L"")) {
      ReplaceFileW(app.c_str(), previous.c_str(), nullptr, 0, nullptr, nullptr);
      throw Error{"disk"};
    }
    return 0;
  } catch (...) {
    if (gate != INVALID_HANDLE_VALUE)
      CloseHandle(gate);
    if (!fs::exists(app) && fs::exists(previous))
      MoveFileW(previous.c_str(), app.c_str());
    try {
      save(root / L"Core/run/desktop-update.failed", "failed");
    } catch (...) {
    }
    if (restart && fs::exists(app))
      launch(app, L"");
    return 5;
  }
}
struct State {
  string phase = "idle", next;
};
struct Service {
  fs::path root;
  HWND hwnd{};
  jthread task;
  State state;
  bool enabled = true, testing = false, manual = false, started = false;
  void show() {
    if (!hwnd)
      return;
    auto event = make_unique<State>(state);
    if (PostMessageW(hwnd, completed, 1, reinterpret_cast<LPARAM>(event.get())))
      event.release();
  }
  void start(HWND target, const fs::path &directory, bool test) {
    hwnd = target;
    root = directory;
    testing = test;
    try {
      enabled = objectFile(setting).value("enabled", true);
      if (fs::exists("run/desktop-update.failed"))
        state.phase = "disk";
      else if (enabled && fs::exists(root / metadata)) {
        staged(root);
        state = {"ready", Release(readFile(root / metadata, 4096)).number};
      }
    } catch (...) {
      state.phase = "disk";
    }
    if (!testing)
      SetTimer(hwnd, schedule, 8000, nullptr);
  }
  void check(bool download) {
    if (state.phase == "checking" || state.phase == "loading" ||
        state.phase == "ready")
      return;
    if (testing) {
      state = {"current", {}};
      show();
      return;
    }
    manual = download && !enabled;
    state = {"checking", {}};
    show();
    task = jthread([this, download](stop_token stop) {
      auto publish = [&](State s) {
        auto result = make_unique<State>(move(s));
        if (!stop.stop_requested() &&
            PostMessageW(hwnd, completed, 0,
                         reinterpret_cast<LPARAM>(result.get())))
          result.release();
      };
      try {
        const wstring source = L"/exfador/cxh-fp-desktop/releases/";
        auto body =
            fetch(source + L"latest/download/desktop-update.json", 4096, stop);
        Release candidate(body);
        if (!candidate.newer()) {
          publish({"current", {}});
          return;
        }
        if (!download) {
          publish({"available", candidate.number});
          return;
        }
        publish({"loading", candidate.number});
        auto bytes = fetch(source + L"download/v" + wide(candidate.number) +
                               L"/CXH-FP-Desktop-x64.update",
                           candidate.size, stop);
        candidate.verify(bytes);
        if (stop.stop_requested())
          return;
        save(root / payload, bytes);
        save(root / metadata, body);
        DeleteFileW(L"run/desktop-update.failed");
        publish({"ready", candidate.number});
      } catch (const Error &e) {
        publish({e.key == "offline"     ? "offline"
                 : e.key == "signature" ? "signature"
                                        : "disk",
                 {}});
      } catch (...) {
        publish({"signature", {}});
      }
    });
  }
  void tick() {
    SetTimer(hwnd, schedule, interval, nullptr);
    if (enabled && state.phase != "disk")
      check(true);
  }
  bool prepare(bool restart) {
    if (started || state.phase != "ready" || testing || (!enabled && !manual))
      return false;
    try {
      staged(root);
      auto app = root / appName, copy = root / helper;
      local(copy);
      wchar_t name[32768]{};
      GetModuleFileNameW(nullptr, name, 32768);
      need(_wcsicmp(name, app.c_str()) == 0, "disk");
      save(copy, readFile(app, limit));
      auto mode = restart ? L"--apply-restart " : L"--apply-exit ";
      need(launch(copy, mode + to_wstring(GetCurrentProcessId())), "disk");
      started = true;
      return true;
    } catch (...) {
      state.phase = "disk";
      show();
      return false;
    }
  }
  void command(const string &op) {
    if (op == "check")
      check(enabled);
    else if (op == "download" && state.phase == "available")
      check(true);
    else if (op == "restart") {
      if (prepare(true))
        PostMessageW(hwnd, WM_CLOSE, 0, 0);
    } else if (op == "toggle" && state.phase != "checking" &&
               state.phase != "loading") {
      try {
        save(setting, J{{"enabled", !enabled}}.dump());
        enabled = !enabled;
        state = {};
        if (!enabled)
          discard(root);
        else
          check(true);
      } catch (...) {
        state.phase = "disk";
      }
      show();
    } else
      show();
  }
  void finish() {
    if (task.joinable()) {
      task.request_stop();
      task.join();
    }
    if (!started)
      prepare(false);
  }
};
}
