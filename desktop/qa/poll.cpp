#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <cassert>
#include <controller.hpp>
#include <iostream>

int main() {
  auto before = fs::current_path();
  auto base = fs::temp_directory_path() /
              ("cxh-poll-" + to_string(GetCurrentProcessId()) + "-" +
               to_string(GetTickCount64()));
  if (!fs::create_directory(base))
    return 1;
  fs::current_path(base);
  fs::create_directories("plugins");
  fs::create_directories("storage/core/orders/123");
  save(mainCfg, "[FunPay]\nautoRaise: 0\n");
  save("logs/log.log", "2026-01-01 10:10:30 | INFO | test | before\n");
  string goods;
  for (int i = 0; i < 5000; i++)
    goods += "test-" + to_string(i) + "\n";
  for (int i = 0; i < 24; i++)
    save(stockDir / (to_string(i) + ".txt"), goods);
  for (int i = 0; i < 200; i++) {
    ofstream out("storage/core/orders/123/" + to_string(i) + ".json");
    out << J{{"id", to_string(i)}, {"status", "PAID"}, {"updated", i}}.dump();
  }
  {
    Controller c;
    J data = {{"silent", true}};
    auto poll = [&]() {
      auto reply = c.dispatch({{"action", "read"}, {"data", data}});
      assert(reply.at("ok") == true);
      data["watch"] = reply.value("watch", 0ULL);
      return reply;
    };
    auto initial = poll();
    assert(initial.at("view").at("stock").size() == 24);
    assert(initial.at("view").at("orders").size() == 200);
    for (int i = 0; i < 4; i++)
      poll();
    auto start = steady_clock::now();
    size_t bytes = 0;
    for (int i = 0; i < 30; i++)
      bytes += poll().dump().size();
    auto elapsed =
        duration_cast<microseconds>(steady_clock::now() - start).count();
    cout << "30 quiet polls, 120000 stock items, 200 local orders: " << elapsed
         << " us, " << bytes << " bytes" << endl;
#ifndef BEFORE_CHANGES
    assert(bytes < 4096);
    auto old = data;
    save("logs/log.log", "2026-01-01 10:10:31 | INFO | test | after\n");
    auto patch = poll();
    assert(patch.at("patch").at("logs")[0][2] == "after");
    data = old;
    assert(poll().at("view").at("logs")[0][2] == "after");
    save(stockDir / "0.txt", "new\n");
    assert(poll().at("view").at("stock")[0]["count"] == 1);
    save("storage/core/orders/123/201.json",
         "{\"id\":\"201\",\"updated\":300}");
    assert(poll().at("view").at("orders")[0]["id"] == "201");
    save(prefs, "{\"theme\":\"light\"}");
    assert(poll().at("view").at("theme") == "light");
    save(mainCfg, "[FunPay]\nautoRaise: 1\n");
    assert(poll().at("view").at("flags")["autoRaise"] == true);
    save("plugins/test.py", "NAME = 'Example'\n");
    assert(poll().at("view").at("plugins").size() == 1);
    auto full = c.dispatch({{"action", "read"}, {"data", J::object()}});
    assert(full.contains("view"));
    cout << "Invalidation passed" << endl;
#endif
  }
  fs::current_path(before);
  fs::remove_all(base);
}
