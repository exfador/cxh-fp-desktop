#pragma once
#include "store.hpp"
#include <cmath>
#include <cstring>
#include <wincrypt.h>

namespace notices {
inline constexpr int rate = 24000, maxBytes = rate * 2 * 8;
inline const map<string, string> tones = {{"message", "drop"},
                                          {"paid", "coins"},
                                          {"closed", "chord"},
                                          {"refund", "wave"},
                                          {"review", "stars"},
                                          {"connection", "alert"}};
inline bool builtIn(const string &name) {
  return any_of(tones.begin(), tones.end(),
                [&](const auto &v) { return name == v.second; });
}
inline fs::path audioPath(const string &kind) {
  need(tones.contains(kind));
  return fs::path("storage/desktop-sounds") / (kind + ".wav");
}
inline J settings(const J &prefs) {
  J result = {{"enabled", true},
              {"sound", true},
              {"preview", false},
              {"tray", false},
              {"projectLinks", true},
              {"projectDay", 0},
              {"volume", 65}};
  const auto saved = prefs.value("notify", J::object());
  if (saved.is_object()) {
    for (auto key : {"enabled", "sound", "preview", "tray", "projectLinks"})
      if (saved.contains(key) && saved.at(key).is_boolean())
        result[key] = saved.at(key);
    if (saved.contains("projectDay") && saved.at("projectDay").is_number_integer() &&
        saved.at("projectDay") >= 0 && saved.at("projectDay") <= 99991231)
      result["projectDay"] = saved.at("projectDay");
    if (saved.contains("volume") && saved.at("volume").is_number_integer())
      result["volume"] = clamp(saved.at("volume").get<int>(), 0, 100);
  }
  for (const auto &[kind, tone] : tones) {
    auto &rule = result[kind];
    rule = {{"on", true}, {"tone", tone}, {"file", ""}};
    if (!saved.contains(kind) || !saved.at(kind).is_object())
      continue;
    const auto &s = saved.at(kind);
    if (s.contains("on") && s.at("on").is_boolean())
      rule["on"] = s.at("on");
    if (s.contains("file") && s.at("file").is_string() &&
        !s.at("file").get_ref<const string &>().empty() &&
        fs::is_regular_file(audioPath(kind)))
      rule["file"] = s.at("file");
    if (s.contains("tone") && s.at("tone").is_string()) {
      string name = s.at("tone");
      if (builtIn(name) || name == "silent" ||
          (name == "custom" && rule["file"] != ""))
        rule["tone"] = name;
    }
  }
  return result;
}
inline string wav(const string &pcm) {
  need(pcm.size() >= 2 && pcm.size() <= maxBytes && pcm.size() % 2 == 0,
       "sound");
  string head("RIFF....WAVEfmt \x10\0\0\0\1\0\1\0........\2\0\x10\0data....",
              44);
  auto put = [&](size_t pos, uint32_t n) { memcpy(&head[pos], &n, 4); };
  put(4, 36 + pcm.size());
  put(24, rate);
  put(28, rate * 2);
  put(40, pcm.size());
  return head + pcm;
}
inline void update(J &prefs, const J &change) {
  auto config = settings(prefs);
  const string key = field(change, "key", 16);
  const auto &v = change.at("value");
  if (key == "volume") {
    need(v.is_number_integer() && v >= 0 && v <= 100);
    config[key] = v;
  } else if (key == "projectDay") {
    need(v.is_number_integer() && v >= 10000101 && v <= 99991231);
    config[key] = v;
  } else if (key == "enabled" || key == "sound" || key == "preview" ||
             key == "tray" || key == "projectLinks") {
    need(v.is_boolean());
    config[key] = v;
  } else {
    need(tones.contains(key));
    auto &rule = config[key];
    if (v.is_boolean())
      rule["on"] = v;
    else if (change.contains("pcm")) {
      const string name = field(change, "name", 180);
      need(v == "custom" && name.find_first_of("\\/") == string::npos, "sound");
      const auto &encoded = change.at("pcm").get_ref<const string &>();
      DWORD bytes = 0;
      need(!encoded.empty() && encoded.size() <= maxBytes * 2 &&
               CryptStringToBinaryA(encoded.data(), DWORD(encoded.size()),
                                    CRYPT_STRING_BASE64, nullptr, &bytes,
                                    nullptr, nullptr) &&
               bytes >= 2 && bytes <= maxBytes && bytes % 2 == 0,
           "sound");
      string data(bytes, '\0');
      need(CryptStringToBinaryA(
               encoded.data(), DWORD(encoded.size()), CRYPT_STRING_BASE64,
               reinterpret_cast<BYTE *>(data.data()), &bytes, nullptr, nullptr),
           "sound");
      save(audioPath(key), wav(data));
      rule["file"] = name;
      rule["tone"] = "custom";
    } else {
      need(v.is_string() && (builtIn(v.get<string>()) || v == "silent" ||
                             (v == "custom" && rule["file"] != "")),
           "sound");
      rule["tone"] = v;
    }
  }
  prefs["notify"] = move(config);
}

struct Note {
  double at, hz, gain, decay;
};
inline string synth(const string &tone) {
  static const map<string, vector<Note>> scores = {
      {"drop", {{0, 783.99, .53, .078}, {.061, 1174.66, .35, .093}}},
      {"coins",
       {{0, 659.26, .39, .079},
        {.075, 987.77, .44, .10},
        {.157, 1318.51, .40, .128}}},
      {"chord",
       {{0, 392, .32, .135},
        {.05, 493.88, .29, .135},
        {.106, 587.33, .38, .145},
        {.165, 783.99, .25, .13}}},
      {"wave", {{0, 698.46, .46, .115}, {.14, 466.16, .47, .128}}},
      {"alert", {{0, 932.33, .45, .09}, {.135, 622.25, .48, .11}, {.27, 699, .40, .12}}},
      {"stars",
       {{0, 880, .33, .10},
        {.085, 1108.73, .34, .12},
        {.17, 1479.98, .33, .145},
        {.268, 1318.51, .30, .112}}}};
  const auto &notes = scores.at(tone);
  int frames = 0;
  for (const auto &n : notes)
    frames = max(frames, int((n.at + n.decay * 5.2) * rate));
  vector<double> mix(frames);
  for (const auto &n : notes) {
    for (int i = int(n.at * rate); i < frames; i++) {
      double t = (i - int(n.at * rate)) / double(rate);
      double angle = 6.283185307179586 * n.hz * t;
      double env = (1 - exp(-t * 540)) * exp(-t / n.decay);
      mix[i] += n.gain * env *
                (sin(angle) + .18 * exp(-t * 14) * sin(angle * 2.008) +
                 .07 * sin(angle * 3.018));
    }
  }
  string raw(frames * 2, '\0');
  for (int i = 0; i < frames; i++) {
    auto sample = int16_t(
        lround(31500 * tanh(mix[i]) * min(1.0, (frames - 1 - i) / 480.0)));
    memcpy(&raw[i * 2], &sample, 2);
  }
  return wav(raw);
}
inline string clip(const J &config, const string &kind) {
  need(tones.contains(kind));
  string tone = config.at(kind).at("tone");
  if (tone == "silent" || !config.at("sound").get<bool>() ||
      config.at("volume") == 0)
    return {};
  string data;
  if (tone == "custom") {
    data = readFile(audioPath(kind), maxBytes + 44);
    need(data.size() > 44, "sound");
    data = wav(data.substr(44));
  } else {
    data = synth(tone);
  }
  int level = config.at("volume");
  for (size_t i = 44; i < data.size(); i += 2) {
    int16_t n;
    memcpy(&n, &data[i], 2);
    n = int16_t(n * level / 100);
    memcpy(&data[i], &n, 2);
  }
  return data;
}
}
