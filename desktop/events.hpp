#pragma once
#include "notify.hpp"
#include <deque>
#include <optional>
namespace notices {
struct Event {
  string kind, name, order, preview;
  long long peer = 0;
  bool test = false;
  long long seller = 0;
};
inline string category(const string &code) {
  if (code == "ORDER_PURCHASED" || code == "PAID" || code == "ORDER_REOPENED")
    return "paid";
  if (code == "CLOSED" || code == "ORDER_CONFIRMED" ||
      code == "ORDER_CONFIRMED_BY_ADMIN")
    return "closed";
  if (code == "REFUNDED" || code == "PARTIALLY_REFUNDED" ||
      code == "PARTIAL_REFUND" || code == "REFUND" || code == "REFUND_BY_ADMIN")
    return "refund";
  if (code.find("FEEDBACK") != string::npos)
    return "review";
  return "message";
}
inline bool enabled(const J &cfg, const string &kind) {
  return cfg.at("enabled") == true && cfg.at(kind).at("on") == true;
}
struct Tracker {
  long long account = 0;
  bool chatsReady = false, salesReady = false;
  map<long long, string> chats;
  map<string, string> sales;
  std::set<string> muted;
  map<string, string> seen;
  deque<string> oldest;

  void identify(long long seller) {
    if (account != seller) {
      *this = Tracker{};
      account = seller;
    }
  }
  bool duplicate(const Event &event) {
    if (event.order.empty() || event.kind == "review")
      return false;
    auto [it, inserted] = seen.emplace(event.order, event.kind);
    if (!inserted) {
      if (it->second == event.kind)
        return true;
      it->second = event.kind;
    } else {
      oldest.push_back(event.order);
      if (oldest.size() > 512) {
        seen.erase(oldest.front());
        oldest.pop_front();
      }
    }
    return false;
  }
  vector<Event> contacts(const J &response, const J &cfg) {
    identify(response.at("seller"));
    vector<Event> out;
    muted.clear();
    static const regex ref(R"(#([A-Z0-9]{8})(?![A-Za-z0-9_]))");
    for (const auto &row : response.at("contacts")) {
      long long id = row.at("id");
      string name = row.at("name"), last = row.at("last");
      if (row.at("muted") == true)
        muted.insert(name);
      bool changed = !chats.contains(id) || chats[id] != last;
      chats[id] = last;
      if (!chatsReady || !changed || last.empty())
        continue;
      auto kind = category(row.value("event", ""));
      Event event{kind, name,  {},     row.at("preview").get<string>(),
                  id,   false, account};
      smatch m;
      if (kind != "message" && regex_search(event.preview, m, ref))
        event.order = m[1].str();
      if (kind == "message" && !row.at("unread").get<bool>())
        continue;
      if (!duplicate(event) && row.at("muted") == false && enabled(cfg, kind))
        out.push_back(move(event));
    }
    if (chats.size() > 8192) {
      chats.clear();
      for (const auto &r : response.at("contacts"))
        chats[r.at("id").get<long long>()] = r.at("last");
    }
    chatsReady = true;
    return out;
  }
  vector<Event> orders(const J &response, const J &cfg) {
    if (response.at("seller") != account || !chatsReady)
      return {};
    vector<Event> out;
    map<string, string> next;
    for (const auto &row : response.at("rows")) {
      string key = row.at("id"), status = row.at("status"),
             buyer = row.at("buyer");
      next[key] = status;
      const auto kind = category(status);
      if (kind == "message" || !salesReady ||
          (sales.contains(key) && sales[key] == status))
        continue;
      if (!sales.contains(key) && kind != "paid")
        continue;
      Event event{kind, buyer, key, {}, 0, false, account};
      if (!duplicate(event) && !muted.contains(buyer) && enabled(cfg, kind))
        out.push_back(move(event));
    }
    if (!next.empty() || !salesReady)
      sales = move(next);
    salesReady = true;
    return out;
  }
};

struct Monitor {
  Tracker tracker;
  ULONGLONG contactAt = 0, ordersAt = 0;
  unsigned failures = 0;
  string version;
  J cfg;
  bool running = false, watchingSales = false;
  optional<size_t> unread;
  bool configure() {
    if (!fs::is_regular_file(mainCfg)) {
      if (!cfg.empty())
        *this = Monitor{};
      return false;
    }
    auto now = stamp(prefs);
    if (cfg.empty() || now != version) {
      cfg = settings(objectFile(prefs));
      version = now;
      const bool sales = enabled(cfg, "paid") || enabled(cfg, "closed") ||
                         enabled(cfg, "refund");
      const bool watch =
          sales || enabled(cfg, "message") || enabled(cfg, "review");
      if (running != watch) {
        tracker = Tracker{};
        contactAt = ordersAt = 0;
        failures = 0;
        unread.reset();
      } else if (sales != watchingSales) {
        tracker.salesReady = false;
        ordersAt = 0;
      }
      running = watch;
      watchingSales = sales;
    }
    return running;
  }
  vector<Event> accept(const string &mode, const J &response) {
    auto now = GetTickCount64();
    if (mode == "contacts")
      contactAt = now + 12000;
    else
      ordersAt = now + 45000;
    if (!response.value("ok", false)) {
      if (mode == "contacts") {
        failures = min(failures + 1, 4u);
        contactAt = now + (12000ull << failures);
      }
      return {};
    }
    if (mode == "contacts") {
      failures = 0;
      const auto &list = response.at("inbox").at("contacts");
      unread = count_if(list.begin(), list.end(),
                        [](const auto &c) { return c.at("unread") == true; });
      return tracker.contacts(response.at("inbox"), cfg);
    }
    return tracker.orders(response.at("inbox"), cfg);
  }
  template <class Client> vector<Event> tick(Client &service) {
    if (!configure())
      return {};
    auto now = GetTickCount64();
    string mode;
    if (now >= contactAt)
      mode = "contacts";
    else if (tracker.chatsReady && !failures && now >= ordersAt &&
             watchingSales)
      mode = "recent";
    if (mode.empty())
      return {};
    return accept(mode, service.dispatch({{"data", {{"mode", mode}}}}));
  }
};
}
