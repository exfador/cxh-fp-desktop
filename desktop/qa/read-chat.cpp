#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../inbox.hpp"
#include <iostream>
int main(int argc, char **argv) {
  if (argc != 2 || string(argv[1]) != "--read-only" || !fs::exists(mainCfg))
    return 2;
  inbox::Service service;
  auto r = service.dispatch({{"data", {{"mode", "contacts"}}}});
  if (!r.at("ok").get<bool>()) {
    cout << "List error " << r["error"] << endl;
    return 3;
  }
  auto &rows = r.at("inbox").at("contacts");
  cout << "Conversations " << rows.size() << "; times "
       << count_if(rows.begin(), rows.end(),
                   [](auto &o) { return o["time"] != ""; })
       << endl;
  for (auto &row : rows) {
    if (row["unread"] == true)
      continue;
    auto thread = service.dispatch({{"data",
                                     {{"mode", "history"},
                                      {"peer", row["id"]},
                                      {"seller", r["inbox"]["seller"]}}}});
    if (thread["ok"] == false) {
      cout << "History error " << thread["error"] << endl;
      return 4;
    }
    auto &items = thread["inbox"]["messages"];
    cout << "Already-read history " << items.size() << "; times "
         << count_if(items.begin(), items.end(),
                     [](auto &o) { return o["time"] != ""; })
         << endl;
    break;
  }
}
