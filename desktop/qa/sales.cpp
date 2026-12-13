#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../sales.hpp"
#include <cassert>
#include <iostream>

static J sale(int id, string status = "CLOSED") {
  return {{"id", to_string(id)}, {"status", status},
          {"description", "DO-NOT-STORE-IN-CLEAR"}};
}

int main() {
  const auto base = fs::current_path();
  const auto dir = fs::temp_directory_path() /
      ("cxh-sales-" + to_string(GetCurrentProcessId()) + "-" + to_string(GetTickCount64()));
  if (!fs::create_directory(dir)) return 1;
  fs::current_path(dir);
  SalesArchive history;
  history.open(123);
  assert(history.chunk(0)["rows"].empty());
  history.begin(false);
  history.merge(J::array({sale(1),sale(2)}),"a");
  history.merge(J::array({sale(2),sale(3, "PAID")}),"b");
  assert(history.index.size()==3 && !history.complete);
  try {
    history.merge(J::array({sale(4)}),"b");
    return 2;
  } catch(const Error &e) {
    assert(e.key=="incomplete");
  }
  history.flush();
  assert(readFile(history.file()).find("DO-NOT-STORE-IN-CLEAR")==string::npos);
  SalesArchive copy;
  copy.open(123);
  assert(copy.rows==history.rows && copy.resume=="b");
  copy.begin(false);
  copy.merge(J::array({sale(0),sale(1)}),"new");
  assert(copy.cursor=="b");
  copy.merge(J::array({sale(4)}),"");
  assert(copy.complete && copy.rows.size()==5);
  copy.begin(false);
  copy.merge(J::array({sale(0),sale(1)}),"new");
  assert(copy.cursor=="new");
  copy.merge(J::array({sale(2),sale(3,"REFUNDED")}),"unused");
  assert(copy.cursor.empty() && copy.complete && copy.rows.at(copy.index.at("3"))["status"]=="REFUNDED");
  copy.begin(false);
  copy.merge(J::array({sale(0)}),"a");
  assert(copy.complete && copy.cursor.empty());
  copy.begin(true);
  copy.merge(J::array({sale(0)}),"a");
  assert(!copy.complete && copy.cursor=="a");
  J batch=J::array();
  for(int n=5;n<850;n++) batch.push_back(sale(n));
  copy.merge(batch,"");
  assert(copy.chunk(0)["next"]==400 && copy.chunk(400)["next"]==800 &&
         copy.chunk(800)["next"]==0 && copy.chunk(800)["rows"].size()==50);
  copy.open(456);
  assert(copy.rows.empty() && !copy.complete);
  copy.open(123);
  assert(copy.rows.size()==850 && copy.complete);
  save(copy.file(),"bad data");
  SalesArchive broken;
  broken.open(123);
  assert(broken.index.empty() && !broken.complete);
  broken.begin(false);
  broken.merge(J::array(),"");
  assert(broken.complete && broken.rows.empty());
  fs::current_path(base);
  fs::remove_all(dir);
  cout << "Sales archive tests passed" << endl;
}
