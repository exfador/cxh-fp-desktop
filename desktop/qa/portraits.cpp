#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../inbox.hpp"
#include <cassert>
#include <iostream>

int main(int argc, char **argv) {
  using portrait::source;
  assert(
      source(
          R"html(<div class="avatar-photo" tabindex="0" style="background-image: url(https://sfunpay.com/s/avatar/a.jpg);"></div>)html") ==
      "https://sfunpay.com/s/avatar/a.jpg");
  assert(
      source(
          R"html(<i class="contact-item-photo" style="background: url(&quot;//sfunpay.com/test.jpg?a=1&amp;b=2&quot;)"></i>)html") ==
      "https://sfunpay.com/test.jpg?a=1&b=2");
  assert(source("<img class='avatar-photo' src='/img/user.png'>") ==
         "https://funpay.com/img/user.png");
  assert(source("<img class='product' src='https://sfunpay.com/test.png'>")
             .empty());
  assert(source("<img class='avatar-photo' "
                "src='https://sfunpay.com.example.org/test.png'>")
             .empty());
  assert(source("<img class='avatar-photo' src='data:image/png,123'>").empty());
  assert(source("<div class='avatar-photo'></div>").empty());
  cout << "Avatar extraction OK" << endl;

  if (argc == 1)
    return 0;
  if (argc != 2 || string(argv[1]) != "--read-only" || !fs::exists(mainCfg))
    return 2;
  inbox::Service service;
  const auto contacts = service.dispatch({{"data", {{"mode", "contacts"}}}});
  if (!contacts.at("ok").get<bool>())
    return 3;
  const auto &list = contacts.at("inbox").at("contacts");
  auto countPhotos = [](const J &rows) {
    return count_if(rows.begin(), rows.end(),
                    [](auto &row) { return row.at("photo") != ""; });
  };
  cout << "Contacts with photos " << countPhotos(list) << "/" << list.size()
       << endl;
  auto &client = *service.client;
  try {
    const auto seller = client.profile(client.seller);
    cout << "Shop photo available " << (seller.at("photo") != "") << endl;
    client.release(client.base);
    assert(client.archive.seller == 0);
    const auto sales = client.sales(false, false);
    const auto &rows = sales.at("rows");
    cout << "Sales with buyer photos " << countPhotos(rows) << "/"
         << rows.size() << endl;
    client.release(client.base);
  } catch (...) {
    return 4;
  }
  return client.viewed.empty() ? 0 : 5;
}