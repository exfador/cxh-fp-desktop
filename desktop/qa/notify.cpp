#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define _WIN32_WINNT 0x0A00
#include "../tray.hpp"
#include <cassert>
#include <iostream>

using namespace notices;
static Tray host;
static bool shown = false;
static LRESULT CALLBACK receiveTest(HWND w, UINT msg, WPARAM wp, LPARAM lp) {
  if (msg == callback) {
    if (LOWORD(lp) == NIN_BALLOONSHOW)
      shown = true;
    host.event(LOWORD(lp));
    return 0;
  }
  return DefWindowProcW(w, msg, wp, lp);
}

int main(int argc, char **argv) {
  auto original = fs::current_path();
  auto sandbox = fs::temp_directory_path() /
                 ("cxh-notify-" + to_string(GetCurrentProcessId()) + "-" +
                  to_string(GetTickCount64()));
  if (!fs::create_directory(sandbox))
    return 2;
  fs::current_path(sandbox);
  auto cfg = settings(J::object());
  std::set<string> signatures;
  for (const auto &[kind, tone] : tones) {
    auto data = clip(cfg, kind);
    assert(data.starts_with("RIFF") && data.substr(8, 8) == "WAVEfmt " &&
           data.substr(36, 4) == "data");
    assert(data.size() > 12000 && data.size() < rate * 2 + 44);
    int peak = 0;
    double power = 0;
    for (size_t i = 44; i < data.size(); i += 2) {
      int16_t n;
      memcpy(&n, data.data() + i, 2);
      peak = max(peak, abs(int(n)));
      power += double(n) * n;
    }
    assert(peak > 4000 && peak < 30000);
    assert(power / data.size() > 100000);
    assert(data.ends_with(string(2, '\0')));
    signatures.insert(data);
    auto path =
        original / "build" / "notify-assets" / "audio" / (tone + ".wav");
    save(path, data);
    cout << tone << " duration " << (data.size() - 44) / 48 << "ms, peak "
         << peak << endl;
  }
  assert(signatures.size() == 6);
  J pref;
  pref = J::object();
  assert(cfg.at("projectLinks") == true && cfg.at("projectDay") == 0);
  update(pref, {{"key", "projectDay"}, {"value", 20261213}});
  update(pref, {{"key", "projectLinks"}, {"value", false}});
  update(pref, {{"key", "volume"}, {"value", 0}});
  const auto restored = settings(pref);
  assert(restored.at("projectLinks") == false &&
         restored.at("projectDay") == 20261213 && restored.at("enabled") == true);
  assert(clip(settings(pref), "paid").empty());
  update(pref, {{"key", "volume"}, {"value", 55}});
  update(pref, {{"key", "paid"}, {"value", "silent"}});
  assert(clip(settings(pref), "paid").empty());
  update(pref, {{"key", "message"},
                {"value", "custom"},
                {"name", "new.wav"},
                {"pcm", "AQAIAA=="}});
  assert(clip(settings(pref), "message").size() == 48);
  for (auto invalid : {J{{"key", "message"},
                         {"value", "custom"},
                         {"name", "../../x"},
                         {"pcm", "AQAA"}},
                       J{{"key", "projectLinks"}, {"value", "yes"}},
                       J{{"key", "projectDay"}, {"value", -1}},
                       J{{"key", "projectDay"}, {"value", true}},
                       J{{"key", "volume"}, {"value", 110}},
                       J{{"key", "missing"}, {"value", false}},
                       J{{"key", "paid"}, {"value", "bad"}}}) {
    bool failed = false;
    try {
      update(pref, invalid);
    } catch (const Error &) {
      failed = true;
    }
    assert(failed);
  }
  Tracker track;
  auto list = [](int n, bool muted = false, string code = "NON_SYSTEM",
                 string body = "hello") {
    return J{{"seller", 91},
             {"contacts", J::array({J{{"id", 1},
                                      {"last", to_string(n)},
                                      {"name", "Example"},
                                      {"event", code},
                                      {"muted", muted},
                                      {"unread", true},
                                      {"preview", body}}})}};
  };
  auto page = [](string key, string status) {
    return J{
        {"seller", 91},
        {"rows",
         J::array({J{{"id", key}, {"status", status}, {"buyer", "Example"}}})}};
  };
  assert(track.contacts(list(7), cfg).empty());
  assert(track.orders(page("TEST0001", "PAID"), cfg).empty());
  assert(track.contacts(list(7), cfg).empty());
  assert(track.contacts(list(8), cfg).at(0).kind == "message");
  assert(track.contacts(list(8), cfg).empty());
  assert(track.contacts(list(9, true), cfg).empty());
  assert(track.orders(page("TEST0001", "CLOSED"), cfg).empty());
  assert(track.contacts(list(10, false, "ORDER_PURCHASED", "#TEST0002"), cfg)
             .at(0)
             .kind == "paid");
  assert(track.orders(page("TEST0002", "PAID"), cfg).empty());
  assert(track.orders(page("TEST0002", "CLOSED"), cfg).at(0).kind == "closed");
  assert(track.contacts(list(11, false, "ORDER_CONFIRMED", "#TEST0002"), cfg)
             .empty());
  assert(track.contacts(list(12, false, "PARTIAL_REFUND", "#TEST0002"), cfg)
             .at(0)
             .kind == "refund");
  assert(track.contacts(list(13, false, "NEW_FEEDBACK", "#TEST0002"), cfg)
             .at(0)
             .kind == "review");
  cfg["message"]["on"] = false;
  assert(track.contacts(list(14), cfg).empty());
  cfg["message"]["on"] = true;
  assert(track.contacts(list(14), cfg).empty());
  cfg["enabled"] = false;
  assert(track.contacts(list(15), cfg).empty());
  cfg["enabled"] = true;
  auto next = list(16);
  next["seller"] = 92;
  assert(track.contacts(next, cfg).empty());
  assert(track.orders(page("TEST9999", "PAID"), cfg).empty());
  struct Fake {
    J chats, sales;
    int calls = 0;
    J dispatch(const J &job) {
      ++calls;
      return {
          {"ok", true},
          {"inbox", job.at("data").at("mode") == "contacts" ? chats : sales}};
    }
  } fake{list(7), page("TEST0001", "PAID")};
  Monitor background;
  assert(background.tick(fake).empty() && fake.calls == 0);
  save(mainCfg, "fixture");
  assert(background.tick(fake).empty() && fake.calls == 1 &&
         background.unread == 1);
  assert(background.tick(fake).empty() && fake.calls == 2);
  assert(background.tick(fake).empty() && fake.calls == 2);
  fake.chats = list(8);
  background.contactAt = 0;
  assert(background.tick(fake).at(0).kind == "message");
  J prefsData = J::object();
  for (const auto &[key, tone] : tones)
    update(prefsData, {{"key", key}, {"value", false}});
  save(prefs, prefsData.dump());
  assert(background.tick(fake).empty() && !background.running &&
         fake.calls == 3);
  fake.chats = list(9);
  update(prefsData, {{"key", "message"}, {"value", true}});
  save(prefs, prefsData.dump());
  assert(background.tick(fake).empty() && background.running &&
         fake.calls == 4);
  assert(background.tick(fake).empty() && fake.calls == 4);
  fake.sales = page("TEST0002", "PAID");
  update(prefsData, {{"key", "paid"}, {"value", true}});
  save(prefs, prefsData.dump());
  assert(background.tick(fake).empty() && fake.calls == 5);
  fake.sales = page("TEST0003", "PAID");
  background.ordersAt = 0;
  assert(background.tick(fake).at(0).kind == "paid");
  update(prefsData, {{"key", "enabled"}, {"value", false}});
  save(prefs, prefsData.dump());
  assert(background.tick(fake).empty() && fake.calls == 6);
  save(prefs, "{}");
  assert(background.tick(fake).empty() && fake.calls == 7);
  Tray queue;
  queue.testing = true;
  queue.cfg = settings(J::object());
  queue.active = true;
  queue.current = {"message", "Other", {}, {}, 42};
  queue.enqueue({"message", "Example", {}, {}, 1});
  queue.enqueue({"paid", "Example", "TEST0003", {}});
  queue.enqueue({"paid", "Different", "TEST0004", {}});
  assert(queue.waiting.size() == 3);
  queue.enqueue({"mute", "Example", {}, {}, 1});
  assert(queue.waiting.size() == 1 &&
         queue.waiting.front().name == "Different");
  cout << "Background checks, mute queue, no catch-up on resume OK" << endl;
  cout << "Config, PCM, baselines, muted chats, repeated events, orders, "
          "seller isolation OK"
       << endl;

  int exitCode = 0;
  if (argc == 2 && string(argv[1]) == "--banner") {
    WNDCLASSW cls{};
    cls.hInstance = GetModuleHandleW(nullptr);
    cls.lpfnWndProc = receiveTest;
    cls.lpszClassName = L"CxhTrayCheck";
    assert(RegisterClassW(&cls));
    auto w =
        CreateWindowW(cls.lpszClassName, L"CXH FP Desktop", WS_OVERLAPPEDWINDOW,
                      0, 0, 300, 200, nullptr, nullptr, cls.hInstance, nullptr);
    assert(w);
    host.start(w);
    cout << "shell " << bool(GetShellWindow()) << " taskbar "
         << bool(FindWindowW(L"Shell_TrayWnd", nullptr)) << " icon "
         << bool(LoadIconW(cls.hInstance, MAKEINTRESOURCEW(101)))
         << " registered " << host.registered << " settings "
         << enabled(host.cfg, "message") << " test " << host.testing << endl;
    SetLastError(0);
    const auto ok = host.show({"message", "", "", "", 0, true});
    cout << "registered after " << host.registered << " last error "
         << GetLastError() << endl;
    auto start = GetTickCount64();
    MSG msg{};
    while (GetTickCount64() - start < 5500) {
      while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
      }
      Sleep(10);
    }
    cout << "Windows accepted " << ok << ", shown " << shown << ", audio "
         << !host.playing.empty() << endl;
    if (!ok || !shown || host.playing.empty())
      exitCode = 3;
    host.remove();
    DestroyWindow(w);
  }
  fs::current_path(original);
  if (sandbox.parent_path() == fs::temp_directory_path() &&
      sandbox.filename().wstring().starts_with(L"cxh-notify-"))
    fs::remove_all(sandbox);
  return exitCode;
}
