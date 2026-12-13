#define _WIN32_WINNT 0x0A00
#define NTDDI_VERSION 0x0A000003
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>

#include <WebView2.h>
#include <atomic>
#include <condition_variable>
#include <deque>
#include <dwmapi.h>
#include <memory>
#include <mutex>
#include <wrl/client.h>

#include "controller.hpp"
#include "inbox.hpp"
#include "tray.hpp"
#include "update.hpp"
#include "upgrade.hpp"
#include "uuid.hpp"

using Microsoft::WRL::ComPtr;
static HWND window;
static ComPtr<ICoreWebView2Controller> controller;
static ComPtr<ICoreWebView2> web;
static constexpr UINT Ready = WM_APP + 17;
static mutex guard;
static condition_variable changed;
static deque<J> jobs, mail;
static bool closing = false;
static notices::Tray tray;
static desktopRelease::Service updates;
static bool polling = false;
namespace connection {
inline constexpr UINT accountState = WM_APP + 36;
inline const map<string,pair<string,string>> labels = {
  {"funpay",{"FunPay не подтвердил вход. Проверьте авторизацию магазина.","FunPay sign-in failed. Check the shop account."}},
  {"telegram",{"Telegram отклонил токен бота. Проверьте настройки Telegram.","Telegram rejected the token. Check bot settings."}},
  {"shopProxy",{"Прокси FunPay не отвечает. Проверьте подключение.","FunPay proxy is not responding. Check the connection."}},
  {"tgProxy",{"Прокси Telegram не отвечает. Проверьте подключение.","Telegram proxy is not responding. Check the connection."}},
  {"shopNetwork",{"Нет связи с FunPay. Проверьте сеть и прокси.","FunPay is unreachable. Check your network and proxy."}},
  {"tgNetwork",{"Нет связи с Telegram. Проверьте сеть и прокси.","Telegram is unreachable. Check your network and proxy."}},
  {"launch",{"Бот не запустился. Откройте журнал.","Bot startup failed. Check the logs."}},
};
struct Health {
  std::set<string> active, engine;
  string lastStamp, inbox;
  long long expiry = 0;
  bool loaded = false;
  void check() {
    try {
      const fs::path file="run/desktop-health.json";
      auto current=stamp(file);
      if (current!=lastStamp) {
        std::set<string> updates;
        long long until = 0;
        if (current!="-") {
          auto state=J::parse(readFile(file,2048));
          until=state.at("time").get<long long>()+150;
          for (auto &v: state.at("issues")) {
            string code=v.get<string>();
            if (labels.contains(code)) updates.insert(code);
          }
        }
        expiry=until;
        engine=move(updates);
        lastStamp=current;
      }
    } catch (...) {}
    if (expiry<time(nullptr)) engine.clear();
    auto next=engine;
    if (!inbox.empty()) next.insert(inbox);
    if (loaded && next==active) return;
    if (!web) return;
    web->PostWebMessageAsJson(wide(J{{"connectionIssues",next}}.dump()).c_str());
    for (const string &code: next) {
      if (active.contains(code)) continue;
      const auto &text=labels.at(code);
      tray.enqueue({"connection",tray.en?text.second:text.first,"",""});
    }
    active=move(next);
    loaded=true;
  }
};
inline Health health;
}

static void checkMailbox() {
  lock_guard lock(guard);
  if (!closing && !polling && mail.empty()) {
    polling = true;
    mail.push_back({{"id", 0}, {"action", "noticePoll"}});
    changed.notify_all();
  }
}
template <class T> static void worker(deque<J> &queue) {
  T store;
  notices::Monitor monitor;
  while (true) {
    unique_lock lock(guard);
    changed.wait(lock, [&queue] { return closing || !queue.empty(); });
    if (closing && queue.empty())
      return;
    auto job = move(queue.front());
    queue.pop_front();
    lock.unlock();
    const bool poll =
        job.at("id") == 0 && job.value("action", "") == "noticePoll";
    J reply;
    if (!poll)
      reply = store.dispatch(job);
    vector<notices::Event> events;
    if constexpr (is_same_v<T, inbox::Service>) {
      try {
        if (poll)
          events = monitor.tick(store);
        else {
          const auto &data = job.at("data");
          const auto mode = data.value("mode", "");
          if (mode == "contacts" && monitor.configure())
            events = monitor.accept("contacts", reply);
          if (mode == "mute" && reply.value("ok", false) && store.client) {
            const auto peer = data.at("peer").get<long long>();
            const auto &name = store.client->peers.at(peer);
            if (data.at("value") == true) {
              monitor.tracker.muted.insert(name);
              events.push_back({"mute", name, {}, {}, peer});
            } else
              monitor.tracker.muted.erase(name);
          }
        }
      } catch (...) {
      }
    }
    {
      lock_guard state(guard);
      if (poll)
        polling = false;
      if (!closing) {
        if constexpr (is_same_v<T,inbox::Service>) {
          if (store.health >= 0) {
            PostMessageW(window,connection::accountState,store.health,0);
            store.health=-1;
          }
        }
        if (poll && monitor.unread)
          PostMessageW(window, notices::unreadChanged, *monitor.unread, 0);
        monitor.unread.reset();
        for (auto &e : events) {
          auto item = make_unique<notices::Event>(move(e));
          if (PostMessageW(window, notices::delivery, 0,
                           reinterpret_cast<LPARAM>(item.get())))
            item.release();
        }
        if (job.value("action", "") == "style" && reply.value("ok", false))
          PostMessageW(window, notices::settingsChanged, 0, 0);
      }
    }
    if (poll)
      continue;
    reply["id"] = job.at("id");
    WPARAM theme = 0;
    if (reply.contains("view") && reply.at("view").contains("theme"))
      theme = reply.at("view").at("theme") == "light" ? 2 : 1;
    auto text = make_unique<wstring>(
        wide(reply.dump(-1, ' ', false, J::error_handler_t::replace)));
    lock.lock();
    if (!closing && PostMessageW(window, Ready, theme,
                                 reinterpret_cast<LPARAM>(text.get())))
      text.release();
  }
}

template <class T, class A, class B> struct Handler final : T {
  atomic<ULONG> refs{1};
  function<HRESULT(A, B)> call;
  explicit Handler(function<HRESULT(A, B)> f) : call(move(f)) {}
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void **out) override {
    if (!out)
      return E_POINTER;
    *out = nullptr;
    if (id == IID_IUnknown || id == __uuidof(T)) {
      *out = static_cast<T *>(this);
      AddRef();
      return S_OK;
    }
    return E_NOINTERFACE;
  }
  ULONG STDMETHODCALLTYPE AddRef() override { return ++refs; }
  ULONG STDMETHODCALLTYPE Release() override {
    auto n = --refs;
    if (!n)
      delete this;
    return n;
  }
  HRESULT STDMETHODCALLTYPE Invoke(A a, B b) override {
    try {
      return call(a, b);
    } catch (...) {
      return E_FAIL;
    }
  }
};
template <class T, class A, class B> ComPtr<T> handler(HRESULT (*f)(A, B)) {
  ComPtr<T> ptr;
  ptr.Attach(new Handler<T, A, B>(f));
  return ptr;
}
static void setWindowIcons(HWND h, UINT dpi) {
  for (const int which : {ICON_SMALL, ICON_BIG}) {
    const int size = GetSystemMetricsForDpi(
        which == ICON_SMALL ? SM_CXSMICON : SM_CXICON, dpi);
    auto icon = LoadImageW(GetModuleHandleW(nullptr), MAKEINTRESOURCEW(101),
                           IMAGE_ICON, size, size, LR_DEFAULTCOLOR);
    if (icon) {
      auto previous = reinterpret_cast<HICON>(
          SendMessageW(h, WM_SETICON, which, reinterpret_cast<LPARAM>(icon)));
      if (previous)
        DestroyIcon(previous);
    }
  }
}
static void resizeWeb() {
  RECT bounds{};
  GetClientRect(window, &bounds);
  if (controller)
    controller->put_Bounds(bounds);
}
static HRESULT receive(ICoreWebView2 *,
                       ICoreWebView2WebMessageReceivedEventArgs *args) {
  LPWSTR raw = nullptr, source = nullptr;
  if (FAILED(args->get_Source(&source)) || !source)
    return E_FAIL;
  bool valid = wstring_view(source) == L"about:blank";
  CoTaskMemFree(source);
  if (!valid || FAILED(args->get_WebMessageAsJson(&raw)) || !raw)
    return E_FAIL;
  KillTimer(window, 1);
  string s = utf(raw);
  CoTaskMemFree(raw);
  if (s.size() > 8000000)
    return E_INVALIDARG;
  auto msg = J::parse(s, nullptr, false);
  if (!msg.is_object() || !msg.contains("id") ||
      !msg["id"].is_number_unsigned())
    return E_INVALIDARG;
  if (msg.at("id") == 0)
    return E_INVALIDARG;
  if (msg.value("action", "") == "desktopUpdate") {
    updates.command(msg.value("op", ""));
    return S_OK;
  }
  if (msg.value("action", "") == "noticeControl") {
    bool ok = false;
    try {
      const auto &data = msg.at("data");
      const auto op = data.at("op").get<string>();
      const auto kind = data.value("key", "message");
      if (op == "hide")
        ok = tray.hide();
      else if (op == "preview" && notices::tones.contains(kind))
        ok = tray.play(kind);
      else if (op == "test") {
        string category;
        for (const auto name :
             {"message", "paid", "closed", "refund", "review", "connection"}) {
          if (!notices::enabled(tray.cfg, name))
            continue;
          category = name;
          if (tray.cfg.at(name).at("tone") != "silent")
            break;
        }
        if (!category.empty()) {
          tray.enqueue({category, "", "", "", 0, true});
          ok = tray.testing || tray.active;
        }
      }
    } catch (...) {
    }
    const auto reply =
        wide(J{{"noticeResult", msg.at("id")}, {"ok", ok}}.dump());
    if (web)
      web->PostWebMessageAsJson(reply.c_str());
    return S_OK;
  }
  lock_guard lock(guard);
  auto &queue =
      msg.contains("action") && msg["action"] == "inbox" ? mail : jobs;
  if (!closing && queue.size() < 16) {
    queue.emplace_back(move(msg));
    changed.notify_all();
  }
  return S_OK;
}
static bool loading = false;
static HRESULT navigation(ICoreWebView2 *,
                          ICoreWebView2NavigationStartingEventArgs *a) {
  LPWSTR uri = nullptr;
  a->get_Uri(&uri);
  if (!loading)
    a->put_Cancel(TRUE);
  loading = false;
  CoTaskMemFree(uri);
  return S_OK;
}
static HRESULT popup(ICoreWebView2 *,
                     ICoreWebView2NewWindowRequestedEventArgs *a) {
  return a->put_Handled(TRUE);
}
static HRESULT fail() {
  MessageBoxW(window,
              L"Не удалось открыть интерфейс. Проверьте установку Microsoft "
              L"Edge WebView2 и файлы программы.",
              L"CXH FP", MB_ICONERROR);
  PostMessageW(window, WM_CLOSE, 0, 0);
  return E_FAIL;
}
static HRESULT loadPage() {
  loading = true;
  SetTimer(window, 1, 10000, nullptr);
  auto h = FindResourceW(nullptr, MAKEINTRESOURCEW(102), RT_RCDATA);
  auto data = static_cast<const char *>(LockResource(LoadResource(nullptr, h)));
  if (!data)
    return fail();
  auto page = wide({data, SizeofResource(nullptr, h)});
  if (FAILED(web->NavigateToString(page.c_str())))
    return fail();
  return S_OK;
}
static HRESULT created(HRESULT status, ICoreWebView2Controller *value) {
  if (FAILED(status) || !value)
    return fail();
  controller = value;
  if (FAILED(value->get_CoreWebView2(&web)))
    return fail();
  ComPtr<ICoreWebView2Settings> settings;
  web->get_Settings(&settings);
  settings->put_AreDevToolsEnabled(FALSE);
  settings->put_AreDefaultContextMenusEnabled(FALSE);
  settings->put_IsStatusBarEnabled(FALSE);
  settings->put_AreDefaultScriptDialogsEnabled(FALSE);
  ComPtr<ICoreWebView2Settings4> newer;
  if (SUCCEEDED(settings.As(&newer))) {
    newer->put_IsPasswordAutosaveEnabled(FALSE);
    newer->put_IsGeneralAutofillEnabled(FALSE);
    newer->put_AreBrowserAcceleratorKeysEnabled(FALSE);
  }
  EventRegistrationToken token{};
  web->add_WebMessageReceived(
      handler<ICoreWebView2WebMessageReceivedEventHandler>(receive).Get(),
      &token);
  web->add_NavigationStarting(
      handler<ICoreWebView2NavigationStartingEventHandler>(navigation).Get(),
      &token);
  web->add_NewWindowRequested(
      handler<ICoreWebView2NewWindowRequestedEventHandler>(popup).Get(),
      &token);
  resizeWeb();
  if (FAILED(loadPage()))
    return E_FAIL;
  controller->put_IsVisible(!IsIconic(window) &&
                            (tray.testing || IsWindowVisible(window)));
  if (!IsIconic(window))
    controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
  return S_OK;
}
static HRESULT environment(HRESULT status, ICoreWebView2Environment *env) {
  if (FAILED(status) || !env)
    return fail();
  return env->CreateCoreWebView2Controller(
      window,
      handler<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
          created)
          .Get());
}
static LRESULT CALLBACK proc(HWND h, UINT message, WPARAM wp, LPARAM lp) {
  if (message == notices::taskbarCreated && tray.window) {
    tray.registered = false;
    tray.sync();
    return 0;
  }
  switch (message) {
  case desktopRelease::completed: {
    unique_ptr<desktopRelease::State> event(
        reinterpret_cast<desktopRelease::State *>(lp));
    if (!wp)
      updates.state = *event;
    auto &s = updates.state;
    auto reply = wide(J{{"desktopUpdate",
                         {{"current", desktopRelease::version},
                          {"next", s.next},
                          {"phase", s.phase},
                          {"enabled", updates.enabled}}}}
                          .dump());
    if (web)
      web->PostWebMessageAsJson(reply.c_str());
    return 0;
  }
  case notices::delivery: {
    unique_ptr<notices::Event> event(reinterpret_cast<notices::Event *>(lp));
    try {
      tray.enqueue(move(*event));
    } catch (...) {
    }
    return 0;
  }
  case connection::accountState:
    connection::health.inbox = wp==1 ? "funpay" : wp==2 ? "shopProxy" : "";
    connection::health.check();
    return 0;
  case notices::unreadChanged:
    if (web)
      web->PostWebMessageAsJson(wide(J{{"noticeUnread", wp}}.dump()).c_str());
    return 0;
  case notices::settingsChanged:
    tray.sync();
    return 0;
  case notices::callback: {
    try {
      J route = J::object();
      if (LOWORD(lp) == NIN_BALLOONUSERCLICK && tray.active &&
          !tray.current.test) {
        const auto &item = tray.current;
        route = {{"seller", item.seller},
                 {"peer", item.peer},
                 {"name", item.name},
                 {"order", item.order}};
      }
      auto target = tray.event(LOWORD(lp));
      if (!target.empty() && web) {
        route["noticeTarget"] = target;
        web->PostWebMessageAsJson(wide(route.dump()).c_str());
      }
    } catch (...) {
    }
    return 0;
  }
  case WM_SYSCOMMAND:
    if ((wp & 0xfff0) == SC_CLOSE && tray.cfg.value("tray", false) &&
        tray.hide())
      return 0;
    break;
  case WM_GETMINMAXINFO: {
    auto info = reinterpret_cast<MINMAXINFO *>(lp);
    const auto dpi = GetDpiForWindow(h);
    RECT client{0, 0, MulDiv(320, dpi, 96), MulDiv(360, dpi, 96)};
    AdjustWindowRectExForDpi(&client, WS_OVERLAPPEDWINDOW, FALSE, 0, dpi);
    info->ptMinTrackSize = {client.right - client.left,
                            client.bottom - client.top};
    return 0;
  }
  case WM_SIZE:
    if (wp != SIZE_MINIMIZED)
      resizeWeb();
    if (controller)
      controller->put_IsVisible(wp != SIZE_MINIMIZED &&
                                (tray.testing || IsWindowVisible(h)));
    return 0;
  case WM_SHOWWINDOW:
    if (controller)
      controller->put_IsVisible(wp && !IsIconic(h));
    break;
  case WM_MOVE:
    if (controller)
      controller->NotifyParentWindowPositionChanged();
    return 0;
  case WM_DPICHANGED: {
    setWindowIcons(h, HIWORD(wp));
    auto r = reinterpret_cast<RECT *>(lp);
    SetWindowPos(h, nullptr, r->left, r->top, r->right - r->left,
                 r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE);
    return 0;
  }
  case WM_SETFOCUS:
    if (controller)
      controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    return 0;
  case WM_TIMER:
    if (wp == desktopRelease::schedule) {
      updates.tick();
      return 0;
    }
    if (wp == notices::watchTimer) {
      connection::health.check();
      checkMailbox();
      return 0;
    }
    if (wp == notices::nextTimer) {
      tray.next();
      return 0;
    }
    if (wp == 1) {
      KillTimer(h, 1);
      if (MessageBoxW(h,
                      L"Не удалось загрузить панель CXH FP. Повторить запуск?",
                      L"CXH FP", MB_RETRYCANCEL | MB_ICONWARNING) == IDRETRY)
        loadPage();
      else
        PostMessageW(h, WM_CLOSE, 0, 0);
      return 0;
    }
    break;
  case Ready: {
    static WPARAM previous = 0;
    if (wp && wp != previous) {
      previous = wp;
      BOOL dark = wp == 1;
      DwmSetWindowAttribute(h, 20, &dark, sizeof(dark));
      const COLORREF caption = dark ? RGB(14, 17, 23) : RGB(243, 246, 250);
      DwmSetWindowAttribute(h, 35, &caption, sizeof(caption));
    }
    unique_ptr<wstring> data(reinterpret_cast<wstring *>(lp));
    if (web)
      web->PostWebMessageAsJson(data->c_str());
    return 0;
  }
  case WM_CLOSE: {
    KillTimer(h, desktopRelease::schedule);
    updates.task.request_stop();
    KillTimer(h, notices::watchTimer);
    tray.remove();
    {
      lock_guard lock(guard);
      closing = true;
      changed.notify_all();
    }
    if (controller)
      controller->Close();
    web.Reset();
    controller.Reset();
    DestroyWindow(h);
    return 0;
  }
  case WM_DESTROY:
    for (const int which : {ICON_SMALL, ICON_BIG}) {
      auto previous =
          reinterpret_cast<HICON>(SendMessageW(h, WM_SETICON, which, 0));
      if (previous)
        DestroyIcon(previous);
    }
    PostQuitMessage(0);
    return 0;
  }
  return DefWindowProcW(h, message, wp, lp);
}

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, LPWSTR args, int show) {
  try {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    wchar_t exe[32768]{};
    GetModuleFileNameW(nullptr, exe, 32768);
    auto root = fs::path(exe).parent_path();
    if (args && wstring_view(args).starts_with(L"--apply-")) {
      if (fs::path(exe).filename() != desktopRelease::helper)
        return 2;
      return desktopRelease::install(root, args);
    }
    auto dir = root / L"Core";
    fs::create_directories(dir);
    fs::current_path(dir);
    if (args && wstring_view(args) == L"--configure")
      return onboarding::run();
    for (auto name : {"configs", "storage/products", "storage/cache", "plugins",
                      "run", "logs"}) {
      local(name);
      fs::create_directories(name);
    }
    HANDLE singleton =
        CreateFileW(L"run/desktop.lock", GENERIC_WRITE, 0, nullptr, OPEN_ALWAYS,
                    FILE_ATTRIBUTE_NORMAL, nullptr);
    if (singleton == INVALID_HANDLE_VALUE) {
      auto old = FindWindowW(L"CxhShopPanel", nullptr);
      if (old) {
        ShowWindow(old, SW_RESTORE);
        SetForegroundWindow(old);
        return 0;
      }
      throw Error{"lock"};
    }
    try {
      desktopUpgrade::migrate(root);
    } catch (...) {
      desktopUpgradeWarning = true;
    }
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    WNDCLASSW wc{};
    wc.hInstance = instance;
    wc.lpfnWndProc = proc;
    wc.lpszClassName = L"CxhShopPanel";
    wc.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(101));
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hbrBackground = CreateSolidBrush(RGB(14, 17, 23));
    RegisterClassW(&wc);
    RECT desk{};
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &desk, 0);
    auto dpi = GetDpiForSystem();
    int width = min<int>(MulDiv(1250, dpi, 96), desk.right - desk.left - 24);
    int height = min<int>(MulDiv(850, dpi, 96), desk.bottom - desk.top - 24);
    window =
        CreateWindowW(wc.lpszClassName, L"CXH FP Desktop", WS_OVERLAPPEDWINDOW,
                      (desk.right + desk.left - width) / 2,
                      (desk.top + desk.bottom - height) / 2, width, height,
                      nullptr, nullptr, instance, nullptr);
    setWindowIcons(window, GetDpiForWindow(window));
    BOOL dark = TRUE;
    DwmSetWindowAttribute(window, 20, &dark, sizeof(dark));
    const bool toTray = args && wstring_view(args) == L"--tray";
    ShowWindow(window, toTray ? SW_HIDE : show);
    tray.start(window);
    updates.start(window, root, tray.testing);
    if (toTray && !tray.registered)
      ShowWindow(window, SW_SHOWNORMAL);
    auto dll = LoadLibraryExW((root / L"WebView2Loader.dll").c_str(), nullptr,
                              LOAD_LIBRARY_SEARCH_SYSTEM32 |
                                  LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR);
    auto create =
        reinterpret_cast<decltype(&CreateCoreWebView2EnvironmentWithOptions)>(
            GetProcAddress(dll, "CreateCoreWebView2EnvironmentWithOptions"));
    wchar_t appData[32768]{};
    GetEnvironmentVariableW(L"LOCALAPPDATA", appData, 32768);
    auto cache = fs::path(appData) / "CXH FP" / "WebView";
    if (!create ||
        FAILED(create(
            nullptr, cache.c_str(), nullptr,
            handler<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
                environment)
                .Get())))
      fail();
    jthread workers(worker<Controller>, ref(jobs));
    jthread mailbox(worker<inbox::Service>, ref(mail));
    checkMailbox();
    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
    {
      lock_guard lock(guard);
      closing = true;
      changed.notify_all();
    }
    workers.join();
    mailbox.join();
    updates.finish();
    CloseHandle(singleton);
    CoUninitialize();
    return 0;
  } catch (...) {
    MessageBoxW(nullptr,
                L"Нет доступа к рабочей папке. Распакуйте приложение в "
                L"отдельный доступный каталог.",
                L"CXH FP", MB_ICONERROR);
    return 1;
  }
}
