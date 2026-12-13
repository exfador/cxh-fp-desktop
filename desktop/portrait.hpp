#pragma once
#include "store.hpp"

namespace portrait {
inline string source(string_view html) {
  static const regex avatarClass(
      R"re(\sclass\s*=\s*["'][^"']*\b(?:avatar-photo|contact-item-photo|user-link-photo|chat-msg-avatar|media-user-avatar|avatar)\b[^"']*["'])re",
      regex::icase);
  static const regex background(
      R"re(background(?:-image)?\s*:\s*url\(\s*["']?([^)"'\s<>]+)["']?\s*\))re",
      regex::icase);
  static const regex src(R"re(\s(?:data-)?src\s*=\s*["']([^"'\s<>]+)["'])re",
                         regex::icase);
  const auto replace = [](string &s, string_view pattern, char value) {
    for (size_t pos = 0; (pos = s.find(pattern, pos)) != string::npos; ++pos)
      s.replace(pos, pattern.size(), 1, value);
  };
  size_t end = 0;
  while ((end = html.find('<', end)) != string_view::npos) {
    const auto start = end++;
    const auto close = html.find('>', end);
    if (close == string_view::npos)
      break;
    end = close + 1;
    auto tag = html.substr(start, end - start);
    if (tag.size() > 2048 || (tag.find("avatar") == string_view::npos &&
                              tag.find("-photo") == string_view::npos))
      continue;
    if (!regex_search(tag.begin(), tag.end(), avatarClass))
      continue;
    string element(tag);
    replace(element, "&quot;", '"');
    replace(element, "&#39;", '\'');
    smatch url;
    if (!regex_search(element, url, background) &&
        !regex_search(element, url, src))
      continue;
    string value = url[1].str();
    replace(value, "&amp;", '&');
    if (value.starts_with("//"))
      value = "https:" + value;
    if (value.starts_with("/"))
      value = "https://funpay.com" + value;
    if (value.starts_with("https://sfunpay.com/") ||
        value.starts_with("https://funpay.com/") ||
        value.starts_with("https://funpaycdn.com/") ||
        value.starts_with("https://cdn.funpay.com/"))
      return value;
  }
  return {};
}
}
