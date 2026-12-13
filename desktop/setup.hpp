#pragma once
#include "store.hpp"

namespace onboarding {
enum Code {
  Ok = 0,
  Engine = 20,
  Account,
  Agent,
  Token,
  Password,
  TgProxy,
  Telegram,
  Username,
  ShopProxy,
  Write,
  Conflict
};
struct PyObject;
using Obj = PyObject *;
struct Core {
  HMODULE dll;
  template <class T> T get(const char *name) {
    auto address = GetProcAddress(dll, name);
    if (!address)
      throw Engine;
    return reinterpret_cast<T>(address);
  }
  void (*init)() = get<void (*)()>("Py_Initialize");
  Obj (*module)(const char *) =
      get<Obj (*)(const char *)>("PyImport_ImportModule");
  Obj (*attr)(Obj, const char *) =
      get<Obj (*)(Obj, const char *)>("PyObject_GetAttrString");
  int (*set)(Obj, const char *, Obj) =
      get<int (*)(Obj, const char *, Obj)>("PyObject_SetAttrString");
  Obj (*str)(const char *) = get<Obj (*)(const char *)>("PyUnicode_FromString");
  int (*truth)(Obj) = get<int (*)(Obj)>("PyObject_IsTrue");
  Obj (*invoke)(Obj,
                ...) = get<Obj (*)(Obj, ...)>("PyObject_CallFunctionObjArgs");
  int (*finish)() = get<int (*)()>("Py_FinalizeEx");
  void (*decref)(Obj) = get<void (*)(Obj)>("Py_DecRef");
  void (*clear)() = get<void (*)()>("PyErr_Clear");
  vector<Obj> owned;
  Code failure = Engine;
  Core()
      : dll(LoadLibraryExW(
            fs::absolute("runtime/python311.dll").c_str(), nullptr,
            LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32)) {
    if (!dll)
      throw Engine;
    *get<int *>("Py_DontWriteBytecodeFlag") = 1;
    init();
  }
  ~Core() {
    clear();
    for (auto it = owned.rbegin(); it != owned.rend(); ++it)
      decref(*it);
    finish();
  }
  Obj keep(Obj o) {
    if (!o)
      throw failure;
    owned.push_back(o);
    return o;
  }
  Obj text(const string &s) {
    if (s.find('\0') != string::npos)
      throw failure;
    return keep(str(s.c_str()));
  }
  template <class... Args> Obj call(Obj o, const char *method, Args... args) {
    return keep(
        invoke(keep(attr(o, method)), args..., static_cast<Obj>(nullptr)));
  }
  void perform(const J &data) {
    if (fs::exists(mainCfg))
      throw Conflict;
    auto setup = keep(module("first_setup"));
    auto steps = keep(module("app.setup.steps"));
    auto validate = keep(module("app.setup.validation"));
    auto cfg =
        call(setup, "create_config_obj", keep(attr(setup, "default_config")));
    auto put = [&](string section, string key, Obj value) {
      call(cfg, "set", text(section), text(key), value);
    };
    auto fieldValue = [&](const char *key) {
      return text(data.at(key).get_ref<const string &>());
    };
    auto checked = [&](Code code, const char *key, const char *validator) {
      failure = code;
      auto val = fieldValue(key);
      if (truth(call(validate, validator, val)) != 1)
        throw code;
      return val;
    };
    auto account = checked(Account, "account", "valid_golden_key");
    auto agent = checked(Agent, "agent", "valid_user_agent");
    auto token = checked(Token, "bot", "valid_bot_token");
    auto password = checked(Password, "password", "valid_password");
    auto proxy = [&](Code code, const char *key) -> Obj {
      failure = code;
      auto value = fieldValue(key);
      if (!truth(value))
        return nullptr;
      auto verified = call(steps, "checked_proxy", value);
      if (truth(verified) != 1)
        throw code;
      return verified;
    };
    if (auto p = proxy(TgProxy, "tgProxy")) {
      auto api = keep(module("telebot.apihelper"));
      auto dict = keep(get<Obj (*)()>("PyDict_New")());
      call(dict, "__setitem__", text("http"), p);
      call(dict, "__setitem__", text("https"), p);
      if (set(api, "proxy", dict))
        throw TgProxy;
      put("Telegram", "proxy", p);
    }
    failure = Telegram;
    auto user = call(steps, "bot_username", token);
    if (truth(call(validate, "valid_bot_username", user)) != 1)
      throw Username;
    if (auto p = proxy(ShopProxy, "shopProxy")) {
      put("Proxy", "proxy", p);
      put("Proxy", "enable", text("1"));
      put("Proxy", "check", text("1"));
    }
    failure = Write;
    put("FunPay", "golden_key", account);
    if (truth(agent))
      put("FunPay", "user_agent", agent);
    put("Telegram", "token", token);
    put("Telegram", "enabled", text("1"));
    put("Telegram", "secretKeyHash", call(steps, "hash_password", password));
    put("Other", "language",
        text(data.value("lang", "ru") == "en" ? "en" : "ru"));
    for (auto &file : {mainCfg, arCfg, adCfg})
      local(file);
    call(setup, "create_configs");
    call(setup, "write_setup_config", cfg, keep(attr(setup, "MAIN_CONFIG")));
  }
};
inline int run() {
  try {
    string body;
    char buffer[4096];
    DWORD n = 0;
    while (ReadFile(GetStdHandle(STD_INPUT_HANDLE), buffer, sizeof buffer, &n,
                    nullptr) &&
           n) {
      body.append(buffer, n);
      if (body.size() > 32768)
        return Engine;
    }
    auto data = J::parse(body);
    SecureZeroMemory(body.data(), body.size());
    Core core;
    core.perform(data);
    return Ok;
  } catch (Code code) {
    return code;
  } catch (...) {
    return Engine;
  }
}
struct Handle {
  HANDLE value = nullptr;
  void reset() {
    if (value && value != INVALID_HANDLE_VALUE)
      CloseHandle(value);
    value = nullptr;
  }
  ~Handle() { reset(); }
};
inline void submit(const J &data) {
  SECURITY_ATTRIBUTES sec{sizeof(sec), nullptr, TRUE};
  Handle reader, writer, sink;
  need(CreatePipe(&reader.value, &writer.value, &sec, 0), "engine");
  need(SetHandleInformation(writer.value, HANDLE_FLAG_INHERIT, 0), "engine");
  sink.value =
      CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE,
                  &sec, OPEN_EXISTING, 0, nullptr);
  need(sink.value != INVALID_HANDLE_VALUE, "engine");
  wchar_t path[32768]{};
  GetModuleFileNameW(nullptr, path, 32768);
  wstring command = L"\"" + wstring(path) + L"\" --configure";
  STARTUPINFOW si{};
  si.cb = sizeof(si);
  si.dwFlags = STARTF_USESTDHANDLES;
  si.hStdInput = reader.value;
  si.hStdOutput = si.hStdError = sink.value;
  PROCESS_INFORMATION proc{};
  auto payload = data.dump();
  need(payload.size() < 32768, "invalid");
  need(CreateProcessW(path, command.data(), nullptr, nullptr, TRUE,
                      CREATE_NO_WINDOW, nullptr, nullptr, &si, &proc),
       "engine");
  Handle process{proc.hProcess};
  CloseHandle(proc.hThread);
  reader.reset();
  DWORD sent = 0;
  bool ok = WriteFile(writer.value, payload.data(), DWORD(payload.size()),
                      &sent, nullptr);
  SecureZeroMemory(payload.data(), payload.size());
  writer.reset();
  need(ok && sent == payload.size(), "engine");
  auto wait = WaitForSingleObject(process.value, 90000);
  if (wait == WAIT_TIMEOUT) {
    TerminateProcess(process.value, Engine);
    WaitForSingleObject(process.value, 5000);
    throw Error{"timeout"};
  }
  DWORD code = Engine;
  GetExitCodeProcess(process.value, &code);
  if (code == Ok && fs::exists(mainCfg))
    return;
  const map<DWORD, string> messages = {
      {Account, "account"},   {Agent, "agent"},         {Token, "token"},
      {Password, "password"}, {TgProxy, "tgProxy"},     {Telegram, "telegram"},
      {Username, "username"}, {ShopProxy, "shopProxy"}, {Write, "disk"},
      {Conflict, "conflict"}};
  throw Error{messages.contains(code) ? messages.at(code) : "engine"};
}
}
