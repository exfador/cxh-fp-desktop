#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../controller.hpp"
#include <cassert>
#include <iostream>
int main() {
  auto base = fs::current_path();
  auto temp = fs::temp_directory_path() /
              ("cxh-test-" + to_string(GetCurrentProcessId()) + "-" +
               to_string(GetTickCount64()));
  if (!fs::create_directory(temp))
    return 1;
  fs::current_path(temp);
  {
    Controller c;
    auto write = [&](string a, J d) {
      if (!d.contains("revision"))
        d["revision"] = revision();
      return c.dispatch({{"action", a}, {"data", d}});
    };
    save(mainCfg, "[FunPay]\nautoRaise: 0\ncustom: abc\n# stay\n");
    save("run/cardinal.lock", "0");
    save(prefs, R"({"lang":"ru","theme":"dark","other":12})");
    J ui = {{"lang", "ru"}, {"theme", "dark"}};
    assert(c.view()["sorts"].empty());
    ui["sort"] = {{"section", "stock"}, {"mode", "fewest"}};
    assert(write("style", ui)["ok"] == true);
    ui["sort"] = {{"section", "sales"}, {"mode", "price-desc"}};
    assert(write("style", ui)["ok"] == true);
    ui.erase("sort");
    ui["lang"] = "en";
    assert(write("style", ui)["ok"] == true);
    auto restored = Controller{}.view();
    assert(restored["sorts"]["stock"] == "fewest");
    assert(restored["sorts"]["sales"] == "price-desc");
    assert(restored["lang"] == "en" && objectFile(prefs)["other"] == 12);
    ui["sort"] = {{"section", "unexpected"}, {"mode", "recent"}};
    assert(write("style", ui)["error"] == "invalid");
    ui["sort"] = {{"section", "logs"}, {"mode", "#invalid"}};
    assert(write("style", ui)["error"] == "invalid");
    J toggle = {{"name", "autoRaise"}, {"on", true}};
    auto r = revision();
    auto initial = c.view()["versions"]["flag"];
    save(stockDir / "test.txt", "one\ntwo\n");
    J stale = toggle;
    stale["revision"] = r;
    assert(write("flag", stale)["error"] == "conflict");
    auto file = CreateFileW(L"run/cardinal.lock", GENERIC_READ | GENERIC_WRITE,
                            FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                            OPEN_EXISTING, 0, nullptr);
    assert(file != INVALID_HANDLE_VALUE);
    OVERLAPPED ov{};
    assert(LockFileEx(file, LOCKFILE_EXCLUSIVE_LOCK, 0, 1, 0, &ov));
    assert(c.status() == "active");
    assert(write("flag", toggle)["error"] == "live");
    assert(Ini(mainCfg).get("FunPay", "autoRaise") == "0");
    assert(write("stop", J::object()).at("ok") == true);
    assert(c.status() == "stopping");
    assert(UnlockFileEx(file, 0, 1, 0, &ov));
    CloseHandle(file);
    assert(c.status() == "stopped");
    stale["targetVersion"] = initial;
    auto applied = write("flag", stale);
    assert(applied["ok"] == true && applied["applied"] == false);
    assert(write("flag", stale)["error"] == "conflict");
    assert(readFile(mainCfg).find("custom: abc\n# stay") != string::npos);
    assert(Ini(mainCfg).get("FunPay", "autoRaise") == "1");
    assert(write("setup", J::object())["error"] == "conflict");
    assert(write("open", {{"folder", "../"}})["error"] == "invalid");
    vector<future<void>> tasks;
    for (int k = 0; k < 4; k++)
      tasks.emplace_back(async(launch::async, [] {
        Controller independent;
        for (int j = 0; j < 25; j++) {
          auto view = independent.view();
          assert(view.at("stock").at(0).at("count") == 2);
          assert(view.at("flags").at("autoRaise") == true);
        }
      }));
    for (auto &t : tasks)
      t.get();
  }
  fs::current_path(base);
  if (temp.parent_path() == fs::temp_directory_path() &&
      temp.filename().wstring().starts_with(L"cxh-test-"))
    fs::remove_all(temp);
  cout << "OK: sort preferences, conflict handling, lock, stop request, preservation, "
          "validation, 100 concurrent snapshots"
       << endl;
}
