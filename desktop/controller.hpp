#pragma once
#include "setup.hpp"
#include "notify.hpp"
#include "network.hpp"
inline bool desktopUpgradeWarning = false;
inline bool held(const fs::path &path) {
  if (!fs::exists(path))
    return false;
  HANDLE h = CreateFileW(path.c_str(), GENERIC_READ | GENERIC_WRITE,
                         FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                         OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE)
    return true;
  OVERLAPPED ov{};
  bool acquired = LockFileEx(
      h, LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &ov);
  if (acquired)
    UnlockFileEx(h, 0, 1, 0, &ov);
  CloseHandle(h);
  return !acquired;
}
namespace desktopLive {
inline bool ready() { return held("run/desktop-live.lock"); }

inline long long version(const fs::path &path) {
  local(path);
  WIN32_FILE_ATTRIBUTE_DATA info{};
  if (!GetFileAttributesExW(path.c_str(), GetFileExInfoStandard, &info)) {
    auto err = GetLastError();
    need(err == ERROR_FILE_NOT_FOUND || err == ERROR_PATH_NOT_FOUND, "disk");
    return 0;
  }
  ULARGE_INTEGER ticks{};
  ticks.LowPart = info.ftLastWriteTime.dwLowDateTime;
  ticks.HighPart = info.ftLastWriteTime.dwHighDateTime;
  return static_cast<long long>(ticks.QuadPart) - 116444736000000000LL;
}

inline void submit(const string &action, J data) {
  need(ready(), "live");
  const auto id = to_string(GetCurrentProcessId()) + "-" +
                  to_string(system_clock::now().time_since_epoch().count());
  const fs::path command = "run/desktop-request.json";
  const fs::path result = "run/desktop-result.json";
  const auto payload = J{{"id", id},
                         {"action", action},
                         {"data", move(data)},
                         {"deadline", time(nullptr) + 5}}
                           .dump();
  need(payload.size() <= 24 * 1024 * 1024, "large");
  save(command, payload, false);
  auto until = steady_clock::now() + 5s;
  while (steady_clock::now() < until) {
    this_thread::sleep_for(15ms);
    if (!fs::exists(command) && fs::exists(result)) {
      auto ack = J::parse(readFile(result, 1024), nullptr, false);
      if (ack.is_object() && ack.value("id", "") == id) {
        auto error = ack.value("error", "unconfirmed");
        need(error.empty(), error);
        return;
      }
    }
    if (!ready())
      break;
  }
  DeleteFileW(command.c_str());
  throw Error{"unconfirmed"};
}
}

inline HANDLE launchProcess(wstring arguments) {
  auto exe = fs::absolute("runtime/python.exe");
  need(fs::is_regular_file(exe), "engine");
  wstring cmd = L"\"" + exe.wstring() + L"\" -B " + arguments;
  STARTUPINFOW info{};
  info.cb = sizeof(info);
  PROCESS_INFORMATION pi{};
  need(CreateProcessW(exe.c_str(), cmd.data(), nullptr, nullptr, FALSE,
                      CREATE_NO_WINDOW, nullptr, nullptr, &info, &pi),
       "engine");
  CloseHandle(pi.hThread);
  return pi.hProcess;
}
inline void backup(bool create) {
  auto process = launchProcess(create ? L"main.py backup create"
                                      : L"main.py backup check");
  DWORD result = 1;
  auto waited = WaitForSingleObject(process, 120000);
  GetExitCodeProcess(process, &result);
  CloseHandle(process);
  need(waited == WAIT_OBJECT_0 && result == 0, "backup");
}
struct DirectoryWatch {
  HANDLE handle = INVALID_HANDLE_VALUE;
  const wchar_t *path;
  explicit DirectoryWatch(const wchar_t *path) : path(path) {}
  DirectoryWatch(const DirectoryWatch &) = delete;
  ~DirectoryWatch() {
    if (handle != INVALID_HANDLE_VALUE)
      FindCloseChangeNotification(handle);
  }
  bool changed() {
    if (handle != INVALID_HANDLE_VALUE) {
      auto state = WaitForSingleObject(handle, 0);
      if (state == WAIT_TIMEOUT)
        return false;
      if (state == WAIT_OBJECT_0 && FindNextChangeNotification(handle))
        return true;
      FindCloseChangeNotification(handle);
    }
    handle = FindFirstChangeNotificationW(
        path, TRUE, FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_DIR_NAME |
                        FILE_NOTIFY_CHANGE_SIZE | FILE_NOTIFY_CHANGE_LAST_WRITE);
    return true;
  }
};
struct Controller {
  DirectoryWatch configWatch{L"configs"}, stockWatch{L"storage"},
      pluginWatch{L"plugins"};
  unsigned long long watch = 0, lastFull = 0;
  string previousState, logStamp, backupStamp;
  bool previousLive = false;
  HANDLE child = nullptr;
  bool failed = false, firstRead = true;
  ULONGLONG lastBackup = 0;
  ~Controller() {
    if (child)
      CloseHandle(child);
  }
  bool locked() {
    return held("run/cardinal.lock") || held("run/update-supervisor.lock");
  }
  string status() {
    if (child && WaitForSingleObject(child, 0) == WAIT_OBJECT_0) {
      DWORD code = 1;
      GetExitCodeProcess(child, &code);
      CloseHandle(child);
      child = nullptr;
      failed = code != 0;
    }

    if (locked())
      return fs::exists("run/stop.request") ? "stopping" : "active";
    if (child)
      return "waiting";
    return failed ? "failed" : "stopped";
  }
  J view() {
    auto state = status();
    bool configured = fs::exists(mainCfg);
    auto pref = objectFile(prefs);
    J result = {
        {"status", state},
        {"live", state == "active" && desktopLive::ready()},
        {"running", state != "failed" && state != "stopped"},
        {"configured", configured},
        {"coreWarning", desktopUpgradeWarning},
        {"root", utf(fs::current_path().wstring())},
        {"theme", pref.value("theme", "dark")},
        {"lang", pref.value("lang", "ru")},
        {"sorts", pref.value("sorts", J::object())},
        {"notify", notices::settings(pref)},
        {"motion", pref.value("motion", true)},
        {"login", startup::enabled()},
        {"startBot", pref.value("startBot",false)},
        {"version", "1.1.14"},
        {"backup", fs::exists("backup.zip") ? secondsOf("backup.zip") : 0.0}};
    auto orders = async(launch::async, orderRows);
    auto log = async(launch::async, logRows);
    auto stock = async(launch::async, inventory);
    auto before = revision();
    result["versions"] = {{"flag", editVersion(mainCfg)}, {"proxy",editVersion(mainCfg)}, {"template",editVersion(mainCfg)},
                          {"reply", editVersion(arCfg)},
                          {"delivery", editVersion(adCfg)},
                          {"plugin", editVersion(disabled)},
                          {"style", editVersion(prefs)}};
    Ini cfg(mainCfg);
    result["network"] = network::view(cfg);
    result["templates"] = messageSettings::view(cfg);
    result["telegram"] = cfg.get("Telegram", "enabled") == "1";
    for (auto &[flag, section] : flags)
      result["flags"][flag] = cfg.get(section, flag) == "1";
    result["replies"] = rules(false);
    result["delivery"] = rules(true);
    result["plugins"] = plugins();
    result["orders"] = orders.get();
    result["logs"] = log.get();
    result["stock"] = stock.get();
    result["revision"] = before;
    return result;
  }
  void operate(const string &a, const J &d, bool &applied) {
    if (a == "read") {
      if (firstRead) {
        firstRead = false;
        if (!desktopUpgradeWarning && fs::is_regular_file(mainCfg) && objectFile(prefs).value("startBot", false) &&
            status() == "stopped" && !locked()) {
          try { operate("start", {{"revision",revision()}}, applied); }
          catch (...) {failed = true;}
        }
      }
      return;
    }
    if (a == "open") {
      auto dir = d.value("folder", "");
      need(dir.empty() || dir == "configs" || dir == "storage/products" ||
           dir == "logs" || dir == "plugins");
      auto target = dir.empty() ? fs::current_path() : fs::absolute(dir);
      local(target);
      need((INT_PTR)ShellExecuteW(nullptr, L"open", target.c_str(), nullptr,
                                  nullptr, SW_SHOW) > 32,
           "disk");
      return;
    }
    auto current = status();
    if (a == "stop") {
      need(current == "active", "running");
      save("run/stop.request",
           J{{"pid", GetCurrentProcessId()}, {"time", time(nullptr)}}.dump());
      return;
    }
    const bool live = current == "active";
    const bool edit = a == "template" || a == "proxy" || a == "stock" || a == "reply" || a == "delivery" ||
                      a == "flag" || a == "plugin";
    need(a == "style" || a == "backup" || a == "verify" ||
             current == "stopped" || current == "failed" || (live && edit),
         "running");
    applied = live && edit;
    const auto path = a == "style"      ? prefs
                      : a == "stock"    ? stockPath(d)
                      : a == "reply"    ? arCfg
                      : a == "delivery" ? adCfg
                      : a == "plugin"   ? disabled
                                        : mainCfg;
    const auto expected = live && edit ? desktopLive::version(path) : 0;
    if (a == "stock" && !d.at("edit").get<bool>())
      need(!fs::exists(path), "exists");
    else if ((edit || a == "style") && d.contains("targetVersion"))
      need(d.at("targetVersion") == editVersion(path), "conflict");
    else if (a != "backup" && a != "verify")
      need(d.value("revision", "") == revision(), "conflict");
    if (a == "setup") {
      need(!fs::exists(mainCfg), "conflict");
      onboarding::submit(d);
      failed = false;
    } else if (a == "start") {
      need(fs::exists(mainCfg), "config");
      if (fs::exists("run/stop.request"))
        fs::remove("run/stop.request");
      child = launchProcess(L"main.py");
      failed = false;
    } else if (a == "template") {
      auto section = field(d,"section");
      const auto values = messageSettings::validated(d);
      Ini cfg(mainCfg);
      need(cfg.has(section),"config");
      if(live) return desktopLive::submit(a, {{"section",section},{"values",values},{"expected",expected}});
      for(const auto &[key,v]:values.items()) cfg.setField(section,key,v.get<string>());
      cfg.commit();
    } else if (a == "proxy") {
      need(fs::is_regular_file(mainCfg),"config");
      const auto sec = network::section(d);
      const auto address = network::value(d);
      const bool check = d.value("check",true);
      if (live)
        return desktopLive::submit(a, {{"section",sec},{"address",address},
                                       {"check",check},{"expected",expected}});
      network::write(sec,address,check);
    } else if (a == "stock") {
      bool append = d.at("edit").get<bool>();
      need(fs::exists(path) == append, "exists");
      if (live) {
        desktopLive::submit(a, {{"name", utf(path.filename().wstring())},
                                {"edit", append},
                                {"text", stockAdditions(d, {})},
                                {"expected", expected}});
      } else {
        save(path, stockAdditions(d, readFile(path, 32 * 1024 * 1024)), append);
      }
    } else if (a == "reply" || a == "delivery") {
      auto content = proposedRule(d, a == "delivery");
      need(content.size() <= 8 * 1024 * 1024, "large");
      if (live)
        desktopLive::submit(
            a, {{"content", move(content)}, {"expected", expected}});
      else
        save(path, content);
    } else if (a == "flag") {
      auto key = field(d, "name");
      need(flags.contains(key) && fs::exists(mainCfg), "config");
      if (live)
        return desktopLive::submit(a, {{"name", key},
                                       {"on", d.at("on").get<bool>()},
                                       {"expected", expected}});
      Ini cfg(mainCfg);
      need(cfg.has(flags.at(key)), "config");
      cfg.setField(flags.at(key), key, d.at("on").get<bool>() ? "1" : "0");
      cfg.commit();
    } else if (a == "style") {
      auto lang = d.at("lang").get<string>(),
           theme = d.at("theme").get<string>();
      need((lang == "ru" || lang == "en") &&
           (theme == "dark" || theme == "light"));
      auto pref = objectFile(prefs);
      pref["theme"] = theme;
      pref["lang"] = lang;
      if (d.contains("login")) startup::setLogin(d.at("login").get<bool>());
      if (d.contains("startBot")) pref["startBot"] = d.at("startBot").get<bool>();
      if (d.contains("motion")) pref["motion"] = d.at("motion").get<bool>();
      if (d.contains("sort")) {
        const auto &change = d.at("sort");
        const auto section = change.at("section").get<string>();
        const auto mode = change.at("mode").get<string>();
        static const regex sectionId("sales|orders|stock|delivery|reply|plugins|logs|messages");
        static const regex modeId("[a-z][a-z-]{0,31}");
        need(regex_match(section, sectionId) && regex_match(mode, modeId));
        auto &sorts = pref["sorts"];
        if (!sorts.is_object())
          sorts = J::object();
        sorts[section] = mode;
      }
      if (d.contains("notice")) notices::update(pref, d.at("notice"));
      save(prefs, pref.dump());
    } else if (a == "plugin") {
      auto uid = field(d, "uid");
      auto list = plugins();
      need(count_if(list.begin(), list.end(),
                    [&](auto &r) { return r["uid"] == uid; }) == 1,
           "conflict");
      if (live)
        return desktopLive::submit(a, {{"uid", uid},
                                       {"on", d.at("on").get<bool>()},
                                       {"expected", expected}});
      auto ids = disabledIds();
      ids.erase(remove(ids.begin(), ids.end(), uid), ids.end());
      if (!d.at("on").get<bool>())
        ids.push_back(uid);
      save(disabled, ids.dump());
    } else if (a == "backup" || a == "verify") {
      if (a == "backup") {
        need(!lastBackup || GetTickCount64() - lastBackup > 3000, "recent");
        lastBackup = GetTickCount64();
      }
      backup(a == "backup");
    } else
      throw Error{"invalid"};
  }
  J snapshot(const J &req, bool applied) {
    auto &data = req.at("data");
    bool poll = req.at("action") == "read" && data.value("silent", false) &&
                watch && data.value("watch", 0ULL) == watch;
    auto now = GetTickCount64();
    auto state = status();
    bool live = state == "active" && desktopLive::ready();
    string log = stamp("logs/log.log"), backup = stamp("backup.zip");
    bool changed = configWatch.changed();
    changed |= stockWatch.changed();
    changed |= pluginWatch.changed();
    if (poll && !changed && now - lastFull < 60000 && state == previousState &&
        live == previousLive && backup == backupStamp) {
      if (log == logStamp)
        return {{"ok", true}, {"watch", watch}, {"unchanged", true}};
      auto logs = logRows();
      logStamp = log;
      return {{"ok", true}, {"watch", ++watch}, {"patch", {{"logs", move(logs)}}}};
    }
    lastFull = 0;
    auto dataView = view();
    previousState = state;
    previousLive = live;
    lastFull = now;
    logStamp = log;
    backupStamp = backup;
    return {{"ok", true}, {"watch", ++watch}, {"applied", applied},
            {"view", move(dataView)}};
  }
  J dispatch(const J &req) {
    try {
      bool applied = false;
      operate(req.at("action").get<string>(), req.at("data"), applied);
      return snapshot(req, applied);
    } catch (const Error &e) {
      return {{"ok", false}, {"error", e.key}};
    } catch (const fs::filesystem_error &) {
      return {{"ok", false}, {"error", "disk"}};
    } catch (...) {
      return {{"ok", false}, {"error", "config"}};
    }
  }
};
