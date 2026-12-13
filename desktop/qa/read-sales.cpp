#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../inbox.hpp"
#include <iostream>
int main(int argc, char **argv) {
  if (argc != 2 || string(argv[1]) != "--read-only" || !fs::exists(mainCfg))
    return 2;
  inbox::Service service;
  long long seller = 0;
  auto read = [&](string mode, bool more = false) {
    auto r = service.dispatch({{"data", {{"mode", mode}, {"seller", seller}, {"more", more}}}});
    if (!r.at("ok").get<bool>()) {
      cout << mode << " error " << r["error"] << endl;
      return J();
    }
    return r.at("inbox");
  };
  auto shop = read("shop");
  if (shop.is_null()) return 3;
  seller = shop.at("seller");
  cout << "identity " << (seller > 0 && shop.at("name") != "") << endl;
  auto user = read("profile");
  auto balance = read("balance");
  cout << "profile fields " << user.size() << " currencies " << balance.size() << endl;
  map<string, string> ids;
  size_t start = 0;
  do {
    auto part = service.dispatch({{"data", {{"mode","archive"},{"seller",seller},{"start",start}}}});
    if (!part.at("ok").get<bool>()) return 6;
    for (auto &row : part["inbox"]["rows"]) ids[row.at("id")] = row.at("status");
    start = part["inbox"]["next"];
  } while (start);
  cout << "saved " << ids.size() << endl;
  for (int i = 0; i < 120; ++i) {
    if (i) this_thread::sleep_for(5s);
    auto page = read("sales", i > 0);
    if (page.is_null()) return 4;
    for (auto &row : page.at("rows"))
      ids[row.at("id")] = row.at("status");
    if (page["persisted"] != true) return 7;
    cout << "page " << i+1 << " unique " << ids.size() << endl;
    if (page.at("more") == false) {
      map<string, int> counts;
      for (auto &[id, code] : ids) ++counts[code];
      cout << J(counts) << " active match " << (counts["PAID"] == shop["active"]) << endl;
      return !user.is_object() || balance.size() != 3;
    }
  }
  cout << "more pages available" << endl;
  return 5;
}
