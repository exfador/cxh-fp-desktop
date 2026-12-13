#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../inbox.hpp"
#include <iostream>

int wmain(int argc, wchar_t **argv) {
  if (argc != 4 || wstring(argv[1]) != L"--read-only" || !fs::exists(mainCfg))
    return 2;
  const string peer = utf(argv[2]), orderId = utf(argv[3]);
  inbox::Service service;
  auto read = [&](J d) {
    auto result = service.dispatch({{"data", d}});
    if (!result.at("ok").get<bool>()) {
      cout << d["mode"] << " error " << result["error"] << endl;
      return J();
    }
    return result.at("inbox");
  };
  auto list = read({{"mode", "contacts"}});
  if (list.is_null()) return 3;
  for (const auto &row : list.at("contacts")) {
    if (row.at("name") != peer) continue;
    if (row.at("unread") == true) {
      cout << "Skipped unread conversation" << endl;
      return 4;
    }
    J d = {{"mode","history"}, {"peer",row.at("id")}, {"name",row.at("name")},
           {"seller",list.at("seller")}};
    auto history = read(d);
    if (history.is_null()) return 5;
    bool matched = any_of(history.at("messages").begin(),history.at("messages").end(),
                          [&](const J &m){return m.value("order","") == orderId;});
    cout << "Order notification recognized: " << matched << endl;
    if (!matched) return 6;
    d["mode"]="chatOrder";
    d["order"]=orderId;
    auto order = read(d);
    if (!order.is_null())
      cout << "Order details: " << (order.at("id")==orderId &&
         order.at("status")!="" && order.at("price")!="" && order.at("currency")!="")
           << ", product: " << (order.at("description")!="") << endl;
    d["mode"]="chatProfile";
    d["self"]=false;
    auto user=read(d);
    if (!user.is_null())
      cout << "Profile matches member: " << (user.at("uid")==history.at("member") &&
         user.at("name")==row.at("name")) << endl;
    return order.is_null() || user.is_null() ? 7 : 0;
  }
  cout << "Chat not in recent list" << endl;
  return 8;
}
