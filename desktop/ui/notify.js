"use strict";
const notifications = (() => {
  const events = () => ({
    message: ["MessageSquareText", t("Сообщения", "Messages")],
    paid: ["CreditCard", t("Оплата заказа", "Order paid")],
    closed: ["CircleCheck", t("Завершение заказа", "Order completed")],
    refund: ["RotateCcw", t("Возвраты", "Refunds")],
    connection: ["TriangleAlert", t("Ошибки подключения", "Connection errors")],
    review: ["Star", t("Отзывы", "Reviews")],
  });
  const tones = () => ({
    alert: t("Сигнал", "Alert"),
    drop: t("Капля", "Droplet"),
    coins: t("Монеты", "Coins"),
    chord: t("Аккорд", "Chord"),
    wave: t("Волна", "Wave"),
    stars: t("Искры", "Sparks"),
    silent: t("Без звука", "Silent"),
  });
  const action = (id, key, title, disabled = false) =>
    btn(
      "notice:" + id,
      key,
      "",
      "sq",
      `aria-label="${esc(title)}" data-tip="${esc(title)}" ${disabled ? "disabled" : ""}`,
    );
  function flip(key, label, on, disabled = false) {
    return `<button type="button" class="notice-switch" data-act="notice:flip-${key}" role="switch" aria-label="${esc(label)}" aria-checked="${on}" ${disabled ? "disabled" : ""}>${toggle(on)}</button>`;
  }
  function line(key, [glyph, label]) {
    const n = m.notify,
      rule = n[key],
      available = n.enabled && rule.on;
    const sounds = tones();
    if (rule.file) sounds.custom = rule.file;
    const listen = t("Прослушать", "Preview") + " · " + label;
    const upload = t("Выбрать свой звук", "Choose audio file") + " · " + label;
    return `<div class="notice-rule" data-kind="${key}">
      <div class="row notice-label">${badge(glyph)}<strong>${label}</strong></div>
      <div class="row notice-sound">
        <select id="tone-${key}" aria-label="${t("Звук", "Sound")} · ${label}" ${!available || !n.sound ? "disabled" : ""}>
          ${Object.entries(sounds)
            .map(
              ([v, name]) =>
                `<option value="${v}" ${rule.tone === v ? "selected" : ""}>${esc(name)}</option>`,
            )
            .join("")}
        </select>
        ${action("play-" + key, "Play", listen, !available || !n.sound || !n.volume || rule.tone === "silent")}
        ${action("file-" + key, "FolderOpen", upload, !available || !n.sound)}
      </div>
      ${flip(key, label, rule.on, !n.enabled)}
    </div>`;
  }
  const channel = "https://t.me/coxerhub_ch";
  const channelTitle = () => t("Актуальные ссылки COXERHUB", "COXERHUB links");
  function channelButton() {
    return btn(
      "notice:channel",
      "SquareArrowOutUpRight",
      t("Открыть канал", "Open channel"),
      "project-open",
      `title="${channel}"`,
    );
  }
  function reminder() {
    return `<section class="project-note" aria-labelledby="project-title">
      <div class="project-content">
        <span class="project-icon">${icon("Send", 22)}</span>
        <div class="project-copy" role="status">
          <h2 id="project-title">${channelTitle()}</h2>
          <p>${t(
            "Общий чат продавцов, инструкции, боты и плагины — в одном канале Telegram.",
            "Find the latest seller chat link, guides, bots and plugins in one Telegram channel.",
          )}</p>
        </div>
        ${channelButton()}
        ${sq("notice:dismiss", "X", t("Скрыть до завтра", "Hide until tomorrow"))}
      </div>
    </section>`;
  }
  let shownDay = 0;
  let shownOn = "";
  let frame = 0;
  function dismiss() {
    shownOn = "";
    $(".project-note")?.remove();
  }
  async function openChannel() {
    try {
      await inbox.request("link", { url: channel });
      dismiss();
    } catch {
      toast(
        t("Не удалось открыть канал. ", "Could not open channel. ") + channel,
        "error",
      );
    }
  }
  function checkReminder() {
    frame = 0;
    if (
      !m.notify?.projectLinks ||
      document.hidden ||
      page === "messages" ||
      page === "notifications" ||
      pending ||
      interacting() ||
      scrollY > 1 ||
      document.activeElement?.matches("input,textarea,[contenteditable=true]")
    )
      return;
    const header = $(".wrap > .header");
    if (!header || !header.getClientRects().length) return;
    const now = new Date();
    const day =
      now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
    if (day === shownDay || day === m.notify.projectDay) return;
    dismiss();
    header.insertAdjacentHTML("afterend", reminder());
    shownOn = page;
    shownDay = day;
    motion.enter($(".project-note"), 0, -6);
    update("projectDay", day);
  }
  function scheduleReminder() {
    if (!frame) frame = requestAnimationFrame(checkReminder);
  }
  function mount() {
    if (page !== shownOn || !m.notify.projectLinks) shownOn = "";
    if (shownOn)
      $(".wrap > .header").insertAdjacentHTML("afterend", reminder());
    scheduleReminder();
  }
  document.addEventListener("visibilitychange", scheduleReminder);
  document.addEventListener("scrollend", scheduleReminder);
  dialog.addEventListener("close", scheduleReminder);
  window.addEventListener("focus", scheduleReminder);
  setInterval(scheduleReminder, 60000);
  function layout() {
    const n = m.notify,
      active = Object.keys(events()).filter((k) => n[k].on).length;
    const test = t("Проверить", "Test notification");
    const sound = t("Звук", "Sound");
    const show = t("Текст сообщения", "Message previews");
    const tray = t("Закрывать в трей", "Close to tray");
    const all = t("Уведомления Windows", "Windows notifications");
    const vol = t("Громкость", "Volume");
    return `<div class="notice-page">
      <section class="panel notice-config">
        <div class="notice-main">
          <div class="row notice-heading">${badge(n.enabled ? "Bell" : "BellOff")}
            <div class="grow"><h2>${all}</h2><small>${!n.enabled ? t("Выключены для всех событий", "Off for all events") : !active ? t("Все события отключены", "All events are off") : t("Включено событий", "Enabled events") + " · " + active + " / " + Object.keys(events()).length}</small></div>
            ${flip("enabled", all, n.enabled)}
          </div>
          <div class="actions">
            ${btn("notice:hide", "PanelLeftClose", t("В трей", "Hide to tray"), "line")}
            ${btn("notice:test", "Send", test, "primary", n.enabled && active ? "" : "disabled")}
          </div>
        </div>
        <div class="notice-settings">
          <div class="notice-block"><div class="between"><strong>${sound}</strong>${flip("sound", sound, n.sound, !n.enabled)}</div>
          <div class="notice-level">${icon(n.sound && n.volume ? "Volume2" : "VolumeOff", 17)}
            <input id="volume" aria-label="${vol}" type="range" min="0" max="100" step="1" value="${n.volume}" ${n.enabled && n.sound ? "" : "disabled"}>
            <output for="volume">${n.volume}%</output></div></div>
          <div class="notice-block"><div class="between"><strong>${show}</strong>${flip("preview", show, n.preview, !n.enabled)}</div><small>${n.preview ? t("Показывать начало сообщения", "Show a short preview") : t("Показывать только имя", "Show only the sender")}</small></div>
          <div class="notice-block"><div class="between"><strong>${tray}</strong>${flip("tray", tray, n.tray)}</div><small>${n.tray ? t("Крестик скроет панель в трей", "Close hides the panel") : t("Крестик завершит работу панели", "Close exits the panel")}</small></div>
        </div>
      </section>
      <section class="panel project-settings">
        <div class="grow">
          <h2>${channelTitle()}</h2>
          <small>${t("Раз в день показывать в приложении ссылку на канал в Telegram.", "Show a daily reminder in the app with the Telegram channel link.")}</small>
        </div>
        ${channelButton()}
        ${flip("projectLinks", t("Напоминать о ссылках COXERHUB", "Daily COXERHUB links reminder"), n.projectLinks)}
      </section>
      <section class="panel notice-types">
        <div class="notice-title"><h2>${t("События и звуки", "Events and sounds")}</h2><small>${t("Кнопка с папкой добавляет свой звук", "Use the folder button to choose your sound")}</small></div>
        ${Object.entries(events())
          .map(([k, v]) => line(k, v))
          .join("")}
        <input hidden type="file" id="notice-file" accept=".wav,.mp3,.ogg,.m4a,.flac,audio/*">
        <small class="notice-note">${t("MP3, WAV, OGG и другие форматы WebView2 до 12 МБ. Используются первые 8 секунд. Копия звука хранится в папке приложения.", "MP3, WAV, OGG and other WebView2 audio files up to 12 MB. The app keeps a local copy of the first 8 seconds.")}</small>
      </section>
      <p class="notice-help">${t("Уведомления приходят, пока панель открыта или свёрнута в трей. Отключить отдельный диалог можно в его шапке. Проверьте настройки уведомлений Windows и режим «Не беспокоить», если баннеров нет.", "Notifications work while the panel is open or in the tray. Mute individual chats in their header. If banners are missing, check Windows notification settings and Do not disturb.")}</p>
    </div>`;
  }
  function update(key, value, extra = {}) {
    run("style", {
      theme: m.theme,
      lang: m.lang,
      notice: { key, value, ...extra },
    });
  }
  let control = 0;
  function command(id) {
    const [op, key] = id.split("-");
    if (op === "dismiss") return dismiss();
    if (op === "channel") return openChannel();
    if (op === "flip") {
      const current = m.notify[key];
      return update(
        key,
        !(typeof current === "boolean" ? current : current.on),
      );
    }
    if (op === "file") {
      const input = $("#notice-file");
      input.dataset.key = key;
      input.value = "";
      input.click();
      return;
    }
    const request = { op: op === "play" ? "preview" : op, key };
    cxhBridge.postMessage({
      id: (control = ++seq),
      action: "noticeControl",
      data: request,
    });
  }
  cxhBridge.addEventListener("message", ({ data }) => {
    if (data.noticeResult === control && !data.ok)
      toast(
        t(
          "Не удалось запустить звук или уведомление. Проверьте настройки Windows.",
          "Could not play audio or show a notification. Check Windows settings.",
        ),
        "error",
      );
    if (
      ["messages", "orders", "notifications", "settings"].includes(
        data.noticeTarget,
      ) &&
      !dialog.open
    ) {
      if (page !== data.noticeTarget)
        $('[data-act="page:' + data.noticeTarget + '"]')?.click();
      if (page !== data.noticeTarget) return;
      if (page === "messages" && data.peer) inbox.fromBanner(data);
      else if (page === "orders" && data.order) sales.fromBanner(data);
      else if (page !== "notifications") $('[data-act="refresh"]')?.click();
    }
  });
  async function decode(file) {
    if (!file || file.size === 0 || file.size > 12 * 1024 * 1024) throw Error();
    const rate = 24000;
    const audio = await new OfflineAudioContext(1, 1, rate).decodeAudioData(
      await file.arrayBuffer(),
    );
    const frames = Math.min(audio.length, 8 * rate);
    if (frames < rate * 0.03) throw Error();
    const wave = new Float32Array(frames);
    for (let i = 0; i < audio.numberOfChannels; i++) {
      const channel = audio.getChannelData(i);
      for (let j = 0; j < frames; j++)
        wave[j] += channel[j] / audio.numberOfChannels;
    }
    const pcm = new Int16Array(frames);
    let audible = false;
    for (let i = 0; i < frames; i++) {
      const fall = Math.min(1, i / 64, (frames - i - 1) / 480);
      pcm[i] = Math.round(32767 * Math.max(-1, Math.min(1, wave[i])) * fall);
      if (Math.abs(pcm[i]) > 4) audible = true;
    }
    if (!audible) throw Error();
    const bytes = new Uint8Array(pcm.buffer);
    let value = "";
    for (let i = 0; i < bytes.length; i += 8192)
      value += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(value);
  }
  document.addEventListener("input", (e) => {
    if (e.target.id === "volume")
      $(".notice-level output").textContent = e.target.value + "%";
  });
  document.addEventListener("change", async (e) => {
    const input = e.target;
    if (input.id === "volume") return update("volume", Number(input.value));
    if (input.id.startsWith("tone-"))
      return update(input.id.slice(5), input.value);
    if (input.id !== "notice-file" || !input.files?.length) return;
    const file = input.files[0],
      key = input.dataset.key;
    try {
      const pcm = await decode(file);
      if (
        !input.isConnected ||
        input.dataset.key !== key ||
        input.files[0] !== file
      )
        return;
      update(key, "custom", { name: file.name.slice(-160), pcm });
    } catch {
      toast(
        t(
          "Выберите звуковой файл до 12 МБ. Не удалось прочитать звук.",
          "Select a supported audio file up to 12 MB.",
        ),
        "error",
      );
    }
  });
  return { layout, command, mount };
})();
