#pragma once
#include "events.hpp"
#include <mmsystem.h>

namespace notices {
inline constexpr UINT callback = WM_APP + 21, delivery = WM_APP + 22,
                      settingsChanged = WM_APP + 23,
                      unreadChanged = WM_APP + 24;
inline constexpr UINT_PTR watchTimer = 31, nextTimer = 32;
inline const UINT taskbarCreated = RegisterWindowMessageW(L"TaskbarCreated");
inline string headline(const string &kind, bool en) {
  if (kind == "connection") return en ? "Connection issue" : "Ошибка подключения";
  if (kind == "message")
    return en ? "New message" : "Новое сообщение";
  if (kind == "paid")
    return en ? "Order paid" : "Заказ оплачен";
  if (kind == "closed")
    return en ? "Order completed" : "Заказ завершён";
  if (kind == "refund")
    return en ? "Refund" : "Возврат";
  return en ? "Review update" : "Изменение отзыва";
}
template <size_t N> void copyText(wchar_t (&dst)[N], const string &text) {
  auto s = wide(text);
  for (auto &c : s)
    if (c < 32 || c == 0x202e)
      c = ' ';
  if (s.size() >= N) {
    s.resize(N - 2);
    if (!s.empty() && s.back() >= 0xd800 && s.back() <= 0xdbff)
      s.pop_back();
    s += L"…";
  }
  wmemcpy(dst, s.c_str(), s.size() + 1);
}
struct Tray {
  HWND window = nullptr;
  bool en = false, registered = false, testing = false, active = false,
       played = false;
  J cfg;
  string playing;
  Event current;
  deque<Event> waiting;
  NOTIFYICONDATAW icon() const {
    NOTIFYICONDATAW n{};
    n.cbSize = sizeof(n);
    n.hWnd = window;
    n.uID = 1;
    return n;
  }
  bool install() {
    if (testing || registered)
      return true;
    auto n = icon();
    n.uFlags = NIF_ICON | NIF_TIP | NIF_MESSAGE | NIF_SHOWTIP;
    n.uCallbackMessage = callback;
    n.hIcon = LoadIconW(GetModuleHandleW(nullptr), MAKEINTRESOURCEW(101));
    copyText(n.szTip, "CXH FP Desktop");
    if (!Shell_NotifyIconW(NIM_ADD, &n))
      return false;
    n.uVersion = NOTIFYICON_VERSION_4;
    Shell_NotifyIconW(NIM_SETVERSION, &n);
    registered = true;
    return true;
  }
  void stopAudio() {
    if (!playing.empty())
      PlaySoundW(nullptr, nullptr, 0);
    playing.clear();
  }
  void remove() {
    if (registered) {
      auto n = icon();
      Shell_NotifyIconW(NIM_DELETE, &n);
    }
    registered = false;
    KillTimer(window, nextTimer);
    waiting.clear();
    active = false;
    stopAudio();
  }
  template <class Predicate> void cancel(Predicate cancelled) {
    erase_if(waiting, cancelled);
    if (!active || !cancelled(current))
      return;
    auto n = icon();
    n.uFlags = NIF_INFO;
    if (registered)
      Shell_NotifyIconW(NIM_MODIFY, &n);
    stopAudio();
    active = false;
    KillTimer(window, nextTimer);
    if (!waiting.empty())
      SetTimer(window, nextTimer, 350, nullptr);
  }
  void sync() {
    try {
      auto pref = objectFile(prefs);
      auto next = settings(pref);
      en = pref.value("lang", "ru") == "en";
      if (next != cfg) {
        stopAudio();
        cfg = move(next);
        cancel([&](const Event &e) { return !enabled(cfg, e.kind); });
      }
      if (cfg.at("enabled") == true || cfg.at("tray") == true ||
          !IsWindowVisible(window))
        install();
      else
        remove();
    } catch (...) {
      cfg = settings(J::object());
      cfg["enabled"] = false;
      remove();
    }
  }
  void start(HWND w) {
    window = w;
    testing = fs::exists("run/qa-only.marker");
    sync();
    SetTimer(w, watchTimer, 3000, nullptr);
  }
  void reveal() {
    ShowWindow(window, SW_RESTORE);
    SetForegroundWindow(window);
  }
  bool hide() {
    if (!install())
      return false;
    ShowWindow(window, SW_MINIMIZE);
    ShowWindow(window, SW_HIDE);
    return true;
  }
  bool play(const string &kind) {
    try {
      stopAudio();
      playing = clip(cfg, kind);
      if (playing.empty() || testing)
        return true;
      if (PlaySoundW(reinterpret_cast<LPCWSTR>(playing.data()), nullptr,
                     SND_ASYNC | SND_MEMORY | SND_NODEFAULT))
        return true;
      playing.clear();
      return false;
    } catch (...) {
      return false;
    }
  }
  bool show(Event item) {
    if (!enabled(cfg, item.kind))
      return false;
    if (testing)
      return true;
    if (!install())
      return false;
    auto n = icon();
    n.uFlags = NIF_INFO;
    n.dwInfoFlags = NIIF_INFO | NIIF_NOSOUND | NIIF_RESPECT_QUIET_TIME;
    string title = item.test
                       ? (en ? "Test notification" : "Проверка уведомлений")
                       : headline(item.kind, en);
    string body = item.test
                      ? (en ? "Notifications are on." : "Уведомления включены.")
                      : item.name;
    if (!item.order.empty())
      body += " · #" + item.order;
    if (cfg.at("preview") == true && item.kind == "message" &&
        !item.preview.empty())
      body += " · " + item.preview;
    copyText(n.szInfoTitle, "CXH FP · " + title);
    copyText(n.szInfo, body);
    current = move(item);
    played = false;
    active = Shell_NotifyIconW(NIM_MODIFY, &n) != FALSE;
    if (active)
      SetTimer(window, nextTimer, 16000, nullptr);
    return active;
  }
  void next() {
    KillTimer(window, nextTimer);
    active = false;
    while (!waiting.empty()) {
      auto e = move(waiting.front());
      waiting.pop_front();
      if (show(move(e)))
        break;
    }
  }
  void enqueue(Event e) {
    if (e.kind == "mute") {
      cancel([&](const Event &item) {
        return item.peer == e.peer || item.name == e.name;
      });
      return;
    }
    if (!enabled(cfg, e.kind))
      return;
    if (!active) {
      show(move(e));
      return;
    }
    for (auto &old : waiting)
      if (old.kind == e.kind && old.peer == e.peer && old.name == e.name) {
        old = move(e);
        return;
      }
    if (waiting.size() < 6)
      waiting.push_back(move(e));
  }
  string event(UINT event) {
    switch (event) {
    case NIN_BALLOONSHOW:
      if (active && !played && enabled(cfg, current.kind)) {
        played = true;
        QUERY_USER_NOTIFICATION_STATE state{};
        if (FAILED(SHQueryUserNotificationState(&state)) ||
            state == QUNS_ACCEPTS_NOTIFICATIONS || state == QUNS_APP)
          play(current.kind);
      }
      break;
    case NIN_BALLOONHIDE:
    case NIN_BALLOONTIMEOUT:
      if (active)
        next();
      break;
    case NIN_BALLOONUSERCLICK: {
      reveal();
      auto target = current.test   ? "notifications"
                    : current.kind == "connection" ? "settings"
                    : current.peer ? "messages"
                                   : "orders";
      next();
      return target;
    }
    case WM_LBUTTONUP:
    case NIN_SELECT:
    case NIN_KEYSELECT:
      reveal();
      break;
    case WM_CONTEXTMENU:
    case WM_RBUTTONUP: {
      auto menu = CreatePopupMenu();
      AppendMenuW(menu, MF_STRING, 1, en ? L"Open CXH FP" : L"Открыть CXH FP");
      AppendMenuW(menu, MF_STRING, 2, en ? L"Notifications" : L"Уведомления");
      AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
      AppendMenuW(menu, MF_STRING, 3, en ? L"Exit panel" : L"Выйти из панели");
      POINT p{};
      GetCursorPos(&p);
      SetForegroundWindow(window);
      auto choice = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON, p.x,
                                   p.y, 0, window, nullptr);
      DestroyMenu(menu);
      PostMessageW(window, WM_NULL, 0, 0);
      if (choice == 3)
        PostMessageW(window, WM_CLOSE, 0, 0);
      if (choice == 1 || choice == 2)
        reveal();
      if (choice == 2)
        return "notifications";
      break;
    }
    }
    return {};
  }
};
}
