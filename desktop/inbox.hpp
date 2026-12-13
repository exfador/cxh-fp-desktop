#pragma once
#include "setup.hpp"
#include "sales.hpp"
#include "portrait.hpp"
#include "network.hpp"
#include <deque>

namespace inbox {
using onboarding::Obj;
struct Client : onboarding::Core {
  const char *(*unicode)(Obj) = get<const char *(*)(Obj)>("PyUnicode_AsUTF8");
  Obj (*number)(long long) = get<Obj (*)(long long)>("PyLong_FromLongLong");
  Obj (*bytes)(const char *, intptr_t) =
      get<Obj (*)(const char *, intptr_t)>("PyBytes_FromStringAndSize");
  Obj (*iter)(Obj) = get<Obj (*)(Obj)>("PyObject_GetIter");
  Obj (*next)(Obj) = get<Obj (*)(Obj)>("PyIter_Next");
  Obj (*exception)() = get<Obj (*)()>("PyErr_Occurred");

  Obj none = get<Obj>("_Py_NoneStruct");
  Obj account = nullptr, bot = nullptr;
  SalesArchive archive;
  std::set<string> purchaseIds, purchaseCursors;
  string purchaseCursor;
  ~Client() { archive.flush(); }
  size_t base = 0;
  string revisionTag;
  long long seller = 0;
  map<long long, string> peers;
  struct Conversation {
    long long member = 0;
    std::set<string> orders;
  };
  map<long long, Conversation> viewed;
  deque<string> submissions;
  ULONGLONG refreshed = 0;
  void release(size_t limit) {
    clear();
    while (owned.size() > limit) {
      decref(owned.back());
      owned.pop_back();
    }
  }
  string getText(Obj object, const char *key) {
    auto field = keep(attr(object, key));
    if (field == none)
      return {};
    auto value = unicode(call(field, "__str__"));
    if (!value)
      throw onboarding::Engine;
    return value;
  }
  bool yes(Obj o, const char *key) { return truth(keep(attr(o, key))) == 1; }
  string problem() {
    string result = "unavailable";
    if (exception()) {
      auto name = attr(exception(), "__name__");
      if (name) {
        const auto n = unicode(name);
        string error = n ? n : "";
        if (error == "UnauthorizedError" || error == "AccountNotInitiatedError")
          result = "authorization";
        if (error == "ProxyError") result = "proxy";
        if (error == "MessageNotDeliveredError")
          result = "delivery";
        if (error == "ImageUploadError")
          result = "upload";
        decref(name);
      }
    }
    clear();
    return result;
  }
  void connect() {
    auto current = stamp(mainCfg);
    if (account && current == revisionTag &&
        GetTickCount64() - refreshed < 1200000)
      return;
    need(fs::is_regular_file(mainCfg), "config");
    const bool recheck = revisionTag != current && !peers.empty();
    account = nullptr;
    release(0);
    base = 0;
    auto config = keep(module("app.configuration"));
    auto model = call(config, "load_configuration");
    bot =
        call(keep(module("cardinal")), "Cardinal", keep(attr(model, "main")),
             keep(attr(model, "delivery")), keep(attr(model, "response")),
             keep(attr(model, "raw_response")), text("1.1.14"));
    auto api = keep(attr(bot, "account"));
    call(api, "get");
    auto id = stoll(getText(api, "id"));
    if (id != seller) {
      purchaseIds.clear();
      purchaseCursors.clear();
      purchaseCursor.clear();
      peers.clear();
      viewed.clear();
    }
    seller = id;
    account = api;
    base = owned.size();
    if (recheck && !peers.empty()) {
      list();
      release(base);
    }
    revisionTag = current;
    refreshed = GetTickCount64();
  }
  template <class Function> void each(Obj collection, Function fn) {
    auto it = keep(iter(collection));
    while (auto x = next(it)) {
      auto offset = owned.size();
      keep(x);
      fn(x);
      release(offset);
    }
    if (exception())
      throw onboarding::Engine;
  }
  static string timestamp(const string &html, bool list) {
    size_t pos = html.find(list ? "contact-item-time" : "chat-msg-time");
    if (!list && pos == string::npos)
      pos = html.find("chat-msg-date");
    if (pos == string::npos)
      return {};
    auto part = html.substr(pos, 190);
    static const regex clockTime(
        R"re(\b([0-9]{1,2}:[0-9]{2}(?::[0-9]{2})?)\b)re");
    smatch hours;
    if (regex_search(part, hours, clockTime))
      return hours[1].str();
    static const regex time(
        R"re(>(?:\s|<[^>]{1,60}>)*([0-9]{1,2}[:.][0-9]{2}(?:[:.][0-9]{2,4})?)(?:\s|<))re");
    smatch m;
    return regex_search(part, m, time) ? m[1].str() : "";
  }
  static constexpr auto mutePath = "storage/desktop-mute.json";
  string muteKey(long long id) {
    return to_string(seller) + "." + to_string(id);
  }
  J list() {
    auto muted = objectFile(mutePath);
    J rows = J::array();
    map<long long, string> fresh;
    static const regex online(R"re(class=["'][^"']*\bonline\b[^"']*["'])re");
    each(call(account, "request_chats"), [&](Obj o) {
      auto id = stoll(getText(o, "id"));
      auto name = getText(o, "name");
      if (id <= 0 || name.empty() || fresh.count(id))
        return;
      auto html = getText(o, "html");
      if (peers.count(id) && peers[id] != name)
        viewed.erase(id);
      fresh.emplace(id, name);
      auto type = keep(attr(o, "last_message_type"));
      rows.push_back({{"id", id},
                      {"name", name},
                      {"photo", portrait::source(html)},
                      {"preview", getText(o, "last_message_text")},
                      {"event", type == none ? "" : getText(type, "name")},
                      {"last", getText(o, "node_msg_id")},
                      {"unread", yes(o, "unread")},
                      {"muted", muted.contains(muteKey(id))},
                      {"time", timestamp(html, true)},
                      {"online", regex_search(html, online)}});
    });
    erase_if(viewed, [&](const auto &entry) { return !fresh.contains(entry.first); });
    peers = move(fresh);
    return {{"contacts", rows},
            {"owner", getText(account, "username")},
            {"seller", seller}};
  }
  J message(Obj o, long long id) {
    auto author = stoll(getText(o, "author_id"));
    auto who = getText(o, "author");
    const auto html = getText(o, "html");
    if (who.empty())
      who = author == 0        ? "FunPay"
            : author == seller ? getText(account, "username")
                               : peers.at(id);
    return {{"id", stoll(getText(o, "id"))},
            {"name", who},
            {"authorId", author},
            {"mine", seller == author},
            {"system", author == 0},
            {"text", getText(o, "text")},
            {"auto", yes(o, "is_autoreply")},
            {"badge", getText(o, "badge")},
            {"image", getText(o, "image_link")},
            {"photo", author ? portrait::source(html) : string{}},
            {"time", timestamp(html, false)}};
  }
  J history(long long id, long long before) {
    auto records =
        call(account, "get_chat_history", keep(number(id)),
             before ? keep(number(before)) : none, text(peers.at(id)));
    J messages = J::array();
    static const regex orderRef(R"(#([A-Z0-9]{8})(?![A-Za-z0-9_]))");
    long long member = viewed.contains(id) ? viewed.at(id).member : 0;
    std::set<string> found;
    each(records, [&](Obj o) {
      auto item = message(o, id);
      if (before && item["id"] >= before)
        return;
      const auto other = getText(o, "interlocutor_id");
      if (!other.empty()) {
        const auto uid = stoll(other);
        need(uid > 0 && uid != seller && (!member || member == uid), "changed");
        member = uid;
      } else if (!member && !item["mine"].get<bool>() &&
                 !item["system"].get<bool>() && item["name"] == peers.at(id)) {
        member = item["authorId"].get<long long>();
      }
      if (item["system"].get<bool>()) {
        const auto &body = item.at("text").get_ref<const string &>();
        smatch match;
        if (regex_search(body, match, orderRef)) {
          item["order"] = match[1].str();
          found.insert(match[1].str());
        }
      }
      messages.push_back(move(item));
    });
    auto &context = viewed[id];
    context.member = member;
    context.orders.merge(found);
    return {{"messages", move(messages)}, {"member", member}};
  }
  Obj picture(const string &encoded) {
    need(encoded.size() <= 7 * 1024 * 1024, "size");
    DWORD size = 0;
    need(CryptStringToBinaryA(encoded.data(), DWORD(encoded.size()),
                              CRYPT_STRING_BASE64, nullptr, &size, nullptr,
                              nullptr),
         "upload");
    need(size <= 5 * 1024 * 1024 && size > 24, "size");
    string png(size, '\0');
    need(CryptStringToBinaryA(encoded.data(), DWORD(encoded.size()),
                              CRYPT_STRING_BASE64, (BYTE *)png.data(), &size,
                              nullptr, nullptr),
         "upload");
    need(png.starts_with("\x89PNG\r\n\x1a\n"), "upload");
    return keep(bytes(png.data(), size));
  }
  J send(long long id, const J &data) {
    need(viewed.contains(id) && data.at("name") == peers.at(id), "changed");
    auto key = field(data, "nonce", 80);
    need(find(submissions.begin(), submissions.end(), key) == submissions.end(),
         "duplicate");
    auto body = trim(data.at("text").get<string>());
    auto &media = data.at("png").get_ref<const string &>();
    need((!body.empty() || !media.empty()) && wide(body).size() <= 3000 &&
             body.find('\0') == string::npos,
         "invalid");
    submissions.push_back(key);
    if (submissions.size() > 100)
      submissions.pop_front();
    auto target = keep(number(id));
    auto peer = text(peers.at(id));
    J sent = J::array();
    bool uploaded = false;
    try {
      if (!media.empty()) {
        auto response =
            call(account, "send_image", target, picture(media), peer);
        uploaded = true;
        sent.push_back(message(response, id));
      }
      if (!body.empty())
        sent.push_back(message(
            call(account, "send_message", target, text(body), peer), id));
    } catch (onboarding::Code) {
      auto reason = problem();
      return {{"sent", sent},
              {"uploaded", uploaded},
              {"failure", reason == "unavailable" ? "uncertain" : reason}};
    }
    return {{"sent", sent}, {"uploaded", uploaded}};
  }
  string stringValue(Obj o) {
    auto s = unicode(o);
    if (!s)
      throw onboarding::Engine;
    return s;
  }
  string amount(Obj o, const char *key) {
    auto value = stringValue(call(keep(attr(o, key)), "__format__", text(".2f")));
    static const regex money(R"(-?[0-9]{1,14}\.[0-9]{2})");
    need(regex_match(value, money), "format");
    return value;
  }
  J profile(long long uid, bool details = false) {
    auto user = call(account, "get_user", keep(number(uid)));
    auto count = get<intptr_t (*)(Obj)>("PyObject_Size");
    auto lots = count(call(user, "get_lots"));
    auto categories = count(call(user, "get_sorted_lots", keep(number(2))));
    need(lots >= 0 && categories >= 0, "format");
    J result = {{"lots", lots}, {"categories", categories},
                {"photo", getText(user, "profile_photo")}};
    if (details) {
      need(stoll(getText(user, "id")) == uid, "changed");
      result["uid"] = uid;
      result["name"] = getText(user, "username");
      result["online"] = yes(user, "online");
      result["banned"] = yes(user, "banned");
    }
    return result;
  }
  J purchases(bool more) {
    need(!more || !purchaseCursor.empty(), "changed");
    auto data = J::parse(stringValue(call(keep(module("app.desktop_services")),
         "purchase_page", account, more ? text(purchaseCursor) : none)));
    auto cursor = data.at("next").get<string>();
    if (!more) {
      purchaseIds.clear();
      purchaseCursors.clear();
    }
    for (auto &row : data.at("rows")) {
      purchaseIds.insert(row.at("id").get<string>());
      row["photo"] = portrait::source(row.at("portrait").get<string>());
      row.erase("portrait");
    }
    if (!cursor.empty() && !purchaseCursors.insert(cursor).second)
      cursor.clear();
    purchaseCursor = cursor;
    return {{"seller", seller}, {"rows", move(data["rows"])}, {"more", !cursor.empty()}};
  }
  J parameters(Obj order) {
    return J::parse(stringValue(call(keep(module("app.desktop_services")),
                                     "order_parameters", order)));
  }
  J orderInfo(const string &key, bool buying) {
    need(regex_match(key, regex("[A-Z0-9]{6,12}")), "changed");
    if (buying) need(purchaseIds.contains(key), "changed");
    else need(archive.seller == seller && archive.index.contains(key), "changed");
    auto o = call(account, "get_order", text(key));
    need(getText(o, "id") == key &&
         stoll(getText(o, buying ? "buyer_id" : "seller_id")) == seller, "changed");
    auto data = parameters(o);
    data["quantity"] = getText(o, "amount");
    data["status"] = getText(keep(attr(o, "status")), "name");
    auto review = keep(attr(o, "review"));
    data["rating"] = review == none ? "" : getText(review, "stars");
    return data;
  }
  J chatOrder(long long id, const string &key) {
    auto &context = viewed.at(id);
    need(context.orders.contains(key), "changed");
    auto order = call(account, "get_order", text(key));
    const auto buyerId = stoll(getText(order, "buyer_id"));
    const auto vendorId = stoll(getText(order, "seller_id"));
    const auto other = buyerId == seller ? vendorId : buyerId;
    const auto buyer = getText(order, "buyer_username");
    const auto vendor = getText(order, "seller_username");
    need(getText(order, "id") == key && (buyerId == seller || vendorId == seller) &&
             other > 0 && other != seller &&
             (context.member ? other == context.member
                             : (buyerId == seller ? vendor : buyer) == peers.at(id)),
         "changed");
    auto category = keep(attr(order, "subcategory"));
    auto review = keep(attr(order, "review"));
    J result = {{"id", key}, {"member", other}, {"buyer", buyer},
                {"vendor", vendor}, {"buying", buyerId == seller},
                {"status", getText(keep(attr(order, "status")), "name")},
                {"price", amount(order, "sum")},
                {"currency", getText(keep(attr(order, "currency")), "name")},
                {"quantity", getText(order, "amount")},
                {"description", getText(order, "short_description")},
                {"category", category == none ? "" : getText(category, "name")},
                {"rating", review == none ? "" : getText(review, "stars")}};
    result["parameters"] = parameters(order);
    context.member = other;
    return result;
  }
  J balance() {
    auto b = call(bot, "get_balance");
    J result;
    for (string unit : {"rub", "usd", "eur"}) {
      result[unit] = {{"total", amount(b, ("total_" + unit).c_str())},
                      {"available", amount(b, ("available_" + unit).c_str())}};
    }
    return result;
  }
  J sales(bool more, bool full) {
    if (!more) archive.begin(full);
    need(!more || !archive.cursor.empty(), "changed");
    auto page = call(account, "get_sells", more ? text(archive.cursor) : none);
    auto time = keep(module("Utils.funpay_time"));
    auto now = call(time, "funpay_now");
    auto cursor = call(page, "__getitem__", keep(number(0)));
    string nextPage = cursor == none ? "" : stringValue(cursor);
    J rows = J::array();
    each(call(page, "__getitem__", keep(number(1))), [&](Obj item) {
      auto id = getText(item, "id");
      auto status = getText(keep(attr(item, "status")), "name");
      auto unit = getText(keep(attr(item, "currency")), "name");
      auto moment = call(time, "order_moment", keep(attr(item, "date")), now);
      auto when = stringValue(call(moment, "isoformat"));
      auto description = getText(item, "description");
      auto buyer = getText(item, "buyer_username");
      auto category = getText(item, "subcategory_name");
      need(!id.empty() && id.size() <= 64 && rows.size() < 500 &&
               description.size() <= 16384 && buyer.size() <= 512 &&
               category.size() <= 2048, "format");
      rows.push_back({{"id", id}, {"status", status}, {"created", when},
                      {"price", amount(item, "price")}, {"currency", unit},
                      {"buyer", buyer}, {"buyerId", stoll(getText(item, "buyer_id"))},
                      {"photo", portrait::source(getText(item, "html"))},
                      {"description", description},
                      {"category", category}});
    });
    archive.merge(rows, nextPage);
    return {{"seller", seller}, {"rows", move(rows)}, {"more", !archive.cursor.empty()},
            {"synced", archive.synced}, {"persisted", archive.persisted}};
  }
  J recent() {
    auto part = call(account, "get_sells", none);
    J rows = J::array();
    each(call(part, "__getitem__", keep(number(1))), [&](Obj item) {
      rows.push_back({{"id", getText(item, "id")},
                      {"buyer", getText(item, "buyer_username")},
                      {"status", getText(keep(attr(item, "status")), "name")}});
    });
    return {{"seller", seller}, {"rows", move(rows)}};
  }
  J request(const J &d) {
    string mode = d.at("mode");
    if (mode == "proxyCheck") {
      auto address = network::value(d);
      need(!address.empty(),"proxyFormat");
      auto t = GetTickCount64();
      auto response = call(keep(module("app.setup.steps")), "checked_proxy", text(address));
      need(response != none, "proxy");
      return {{"elapsed",GetTickCount64()-t}};
    }
    auto last = refreshed;
    connect();
    if (mode == "shop") {
      if (last == refreshed && GetTickCount64() - refreshed > 30000) {
        call(account, "get");
        if (stoll(getText(account, "id")) != seller) {
          account = nullptr;
          throw Error{"changed"};
        }
        refreshed = GetTickCount64();
      }
      return {{"seller", seller}, {"name", getText(account, "username")},
              {"active", stoll(getText(account, "active_sales"))}};
    }
    if (mode == "catalog") {
      auto user=call(account, "get_user", keep(number(seller)));
      need(stoll(getText(user,"id"))==seller,"changed");
      auto rows=J::parse(stringValue(call(keep(module("app.desktop_services")), "listings", user)));
      return {{"seller",seller},{"rows",move(rows)}};
    }
    if (mode == "purchases" || mode == "orderInfo") {
      need(d.at("seller") == seller, "changed");
      if (mode == "purchases") return purchases(d.value("more", false));
      return orderInfo(field(d, "order", 12), d.value("buying", false));
    }
    if (mode == "sales" || mode == "profile" || mode == "balance" || mode == "archive") {
      need(d.at("seller") == seller, "changed");
      if (mode == "archive" || mode == "sales") {
        archive.open(seller);
        if (mode == "archive")
          return archive.chunk(d.value<size_t>("start", 0));
        return sales(d.value("more", false), d.value("full", false));
      }
      if (mode == "profile")
        return profile(seller);
      return balance();
    }
    if (mode == "contacts")
      return list();
    if (mode == "recent")
      return recent();
    auto id = d.at("peer").get<long long>();
    need(peers.contains(id) && d.at("seller") == seller, "changed");
    if (mode == "chatOrder" || mode == "chatProfile") {
      need(viewed.contains(id) && d.at("name") == peers.at(id), "changed");
      if (mode == "chatOrder")
        return chatOrder(id, field(d, "order", 8));
      const auto uid = d.at("self") == true ? seller : viewed.at(id).member;
      need(uid > 0, "member");
      return profile(uid, true);
    }
    if (mode == "mute") {
      auto settings = objectFile(mutePath);
      if (d.at("value") == true)
        settings[muteKey(id)] = true;
      else
        settings.erase(muteKey(id));
      save(mutePath, settings.dump());
      return {{"saved", true}};
    }
    if (mode == "history")
      return history(id, d.value<long long>("before", 0));
    if (mode == "send")
      return send(id, d);
    throw Error{"invalid"};
  }
};
struct Service {
  int health = -1;
  unique_ptr<Client> client;
  J dispatch(const J &job) {
    J result;
    try {
      if (job.at("data").at("mode") == "link") {
        auto url = field(job.at("data"), "url", 2048);
        static const regex safe(
            R"re(^https://[a-zA-Z0-9.-]+(?:[/?#][^\\\x00-\x20"<>]*)?$)re");
        need(regex_match(url, safe));
        need((INT_PTR)ShellExecuteW(nullptr, L"open", wide(url).c_str(),
                                    nullptr, nullptr, SW_SHOW) > 32,
             "disk");
        return {{"ok", true}, {"inbox", J::object()}};
      }
      if (!client)
        client = make_unique<Client>();
      result = {{"ok", true}, {"inbox", client->request(job.at("data"))}};
    } catch (const Error &e) {
      result = {{"ok", false}, {"error", e.key}};
    } catch (...) {
      auto reason = client ? client->problem() : "engine";
      if (client && reason == "authorization")
        client->refreshed = 0, client->account = nullptr;
      result = {{"ok", false}, {"error", reason}};
    }
    const auto mode = job.at("data").value("mode", "");
    if (mode!="proxyCheck" && mode!="link") {
      const auto reason=result.value("error","");
      if (reason=="authorization") health=1;
      else if (reason=="proxy") health=2;
      else if (result.value("ok",false) && (mode=="contacts" || mode=="shop")) health=0;
    }
    if (client)
      client->release(client->base);
    return result;
  }
};
}
