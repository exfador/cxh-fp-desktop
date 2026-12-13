"use strict";
const $ = (s) => document.querySelector(s),
  dialog = $("#dialog"),
  stage = $("#stage");
let m = { lang: "ru" },
  page = "home",
  seq = 0,
  watch = 0,
  pending = null,
  timer,
  submit;
const t = (ru, en) => (m.lang === "en" ? en : ru);
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const runeKeys = new Set(
  Array.from(document.querySelectorAll("#rune-sprite symbol"), (el) =>
    el.id.slice(5),
  ),
);
function icon(key, n = 20) {
  if (!runeKeys.has(key)) throw Error("Missing Rune icon " + key);
  return `<svg class="rune" width="${n}" height="${n}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#rune-${key}"></use></svg>`;
}
const badge = (k) => `<span class="ic">${icon(k, 22)}</span>`;
const btn = (a, k, title, cls = "line", extra = "") =>
  `<button type="button" class="${cls}" data-act="${a}" ${extra}>${k ? icon(k) : ""}${esc(title)}</button>`;
const sq = (a, k, title, cls = "") =>
  btn(a, k, "", "sq " + cls, `data-tip="${title}" aria-label="${title}"`);
const dateFormats = new Map();
function date(ts) {
  if (!dateFormats.has(m.lang))
    dateFormats.set(
      m.lang,
      new Intl.DateTimeFormat(t("ru-RU", "en-GB"), {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
    );
  return dateFormats.get(m.lang).format(ts * 1000);
}
const pages = () => deviceApp ? deviceApp.pages() : ({
  home: ["House", t("Обзор", "Overview")],
  messages: ["MessageSquareText", t("Сообщения", "Messages")],
  orders: ["Receipt", t("Заказы", "Orders")],
  catalog: ["Tag", t("Лоты", "Listings")],
  stock: ["Package", t("Склад", "Inventory")],
  delivery: ["Truck", t("Автовыдача", "Delivery")],
  reply: ["MailCheck", t("Автоответы", "Auto-replies")],
  flags: ["Zap", t("Автоматизация", "Automation")],
  plugins: ["Puzzle", t("Плагины", "Plugins")],
  backups: ["Folders", t("Копии", "Backups")],
  logs: ["Terminal", t("Журнал", "Logs")],
  notifications: ["Bell", t("Уведомления", "Notifications")],
  settings: ["Settings", t("Настройки", "Settings")],
});
const features = () => ({
  autoRaise: [
    "TrendingUp",
    t("Поднятие лотов", "Raise lots"),
    t(
      "Поднимать доступные лоты по расписанию FunPay.",
      "Raise eligible lots on the FunPay schedule.",
    ),
  ],
  autoDelivery: [
    "Truck",
    t("Автовыдача", "Delivery"),
    t(
      "Отправлять товары после оплаты по вашим правилам.",
      "Send products after payment using your rules.",
    ),
  ],
  autoResponse: [
    "MailCheck",
    t("Автоответы", "Auto-replies"),
    t("Отвечать на команды в чате.", "Reply to chat commands."),
  ],
  sendGreetings: [
    "Sparkles",
    t("Приветствие", "Greetings"),
    t("Приветствовать новых собеседников.", "Greet new contacts."),
  ],
  autoRestore: [
    "Repeat",
    t("Восстановление лотов", "Restore lots"),
    t("Возвращать доступные лоты в продажу.", "Relist available lots."),
  ],
  autoDisable: [
    "EyeOff",
    t("Отключение лотов", "Disable lots"),
    t("Снимать с продажи лоты без остатка.", "Unlist sold-out lots."),
  ],
  multiDelivery: [
    "Layers2",
    t("Выдача по количеству", "Multiple delivery"),
    t(
      "Учитывать количество оплаченных единиц.",
      "Match the number of items paid for.",
    ),
  ],
  requestReview: [
    "Star",
    t("Запрос отзыва", "Review request"),
    t("Напоминать покупателям об отзыве.", "Ask buyers to leave feedback."),
  ],
});
function toast(msg, kind = "info") {
  clearTimeout(timer);
  const el = $("#toast");
  clearTimeout(el._fade);
  el.hidden = false;
  el.className = kind;
  el.innerHTML =
    icon(
      kind === "error"
        ? "CircleAlert"
        : kind === "done"
          ? "CircleCheck"
          : "Info",
      19,
    ) +
    "<span>" +
    esc(msg) +
    "</span>";
  motion.notice();
  timer = setTimeout(() => motion.hideToast(el), 3700);
}
function error(key) {
  const errors = {
    price: t("Проверьте сумму. Укажите до двух знаков после запятой.", "Enter an amount with up to two decimals."),
    device: t("Не удалось открыть хранилище устройства.", "Cannot open device storage."),
    startup: t(
      "Не удалось изменить автозапуск. Проверьте путь к программе и настройки Windows.",
      "Cannot change startup. Check the app location and Windows settings.",
    ),
    proxyFormat: t(
      "Введите IPv4 и порт, например 192.0.2.1:8080.",
      "Enter an IPv4 address and port, e.g. 192.0.2.1:8080.",
    ),
    proxy: t(
      "Проверка не прошла. Проверьте адрес, доступ к прокси и сеть.",
      "Connection failed. Check proxy address, access and network.",
    ),
    sound: t(
      "Не удалось сохранить звук. Выберите другой файл.",
      "Could not save this sound. Choose another file.",
    ),
    invalid: t(
      "Заполните поля и проверьте длину строк.",
      "Check required fields and line length.",
    ),
    duplicate: t(
      "Есть повторяющиеся строки. Проверьте остаток и ввод.",
      "Duplicate items in the file or your input.",
    ),
    exists: t(
      "Имя уже занято или запись удалена.",
      "Name in use or entry missing.",
    ),
    filename: t(
      "Укажите имя файла без пути и специальных символов.",
      "Enter a simple file name without a path.",
    ),
    name: t(
      "Измените название. Символы [ ] | недоступны.",
      "Avoid [ ] | in the name.",
    ),
    format: t(
      "Проверьте UTF-8. Строки не могут начинаться с # или ;",
      "Use UTF-8. Avoid lines starting with # or ;",
    ),
    product: t(
      "Для файла введите $product в сообщение. Без файла уберите $product.",
      "Use $product only with a selected file.",
    ),
    conflict: t(
      "Файлы изменились. Закройте форму и обновите данные.",
      "Files changed. Close the form and refresh.",
    ),
    running: t(
      "Бот запускается или завершает работу.",
      "The bot is starting or shutting down.",
    ),
    live: t(
      "Ядро пока не готово принять изменения. Повторите сохранение через несколько секунд.",
      "The bot is not ready yet. Try saving again shortly.",
    ),
    unconfirmed: t(
      "Бот не подтвердил изменение. Обновите данные и проверьте результат.",
      "No confirmation from the bot. Refresh and check the result.",
    ),
    plugin: t(
      "Не удалось переключить плагин. Проверьте его загрузку в журнале.",
      "Could not switch this plugin. Check the log.",
    ),
    stock: t("Файл склада недоступен.", "Stock file unavailable."),
    config: t(
      "Проверьте формат настроек и локальных данных.",
      "Check configuration and local data formats.",
    ),
    engine: t(
      "Проверьте наличие папки Core и её содержимое.",
      "Check the bundled Core folder.",
    ),
    large: t("Слишком большой файл.", "File too large."),
    backup: t(
      "Не удалось завершить операцию с архивом. Проверьте журнал.",
      "Backup operation failed. Check the log.",
    ),
    recent: t("Подождите несколько секунд.", "Please wait a few seconds."),
  };
  return (
    errors[key] ||
    t(
      "Не удалось прочитать или сохранить данные. Проверьте папку Core.",
      "Could not read or save data. Check the Core directory.",
    )
  );
}
const viewFields = {
  home: ["flags", "stock", "delivery", "replies"],
  stock: ["stock"],
  delivery: ["delivery"],
  reply: ["replies"],
  plugins: ["plugins"],
  flags: ["flags", "live", "templates"],
  backups: ["backup"],
  logs: ["logs"],
  settings: ["root", "motion", "network", "login", "startBot"],
  notifications: ["notify"],
  orders: ["orders"],
};
function affectsPage(previous, next) {
  if (deviceApp) return true;
  if (
    ["lang", "status", "configured", "version"].some(
      (k) => previous[k] !== next[k],
    )
  )
    return true;
  if (sales.remote()) return false;
  return (viewFields[page] || []).some(
    (k) =>
      previous[k] !== next[k] &&
      JSON.stringify(previous[k]) !== JSON.stringify(next[k]),
  );
}
let pointerHeld = false;
document.addEventListener(
  "pointerdown",
  () => {
    pointerHeld = true;
  },
  true,
);
for (const event of ["pointerup", "pointercancel", "blur"])
  window.addEventListener(event, () => {
    pointerHeld = false;
  });
function interacting() {
  const sel = getSelection();
  return (
    pointerHeld ||
    dialog.open ||
    choices.active() ||
    document.body.classList.contains("menu") ||
    (!!sel && !sel.isCollapsed && stage.contains(sel.anchorNode))
  );
}
cxhBridge.addEventListener("message", ({ data }) => {
  if (!pending || data.id !== pending.id) return;
  const { action, msg, silent } = pending;
  pending = null;
  document.body.removeAttribute("aria-busy");
  if (silent && interacting()) return;
  if (!data.ok) {
    if (action === "setup" && dialog.open) {
      setupError(data.error);
      return;
    }
    if (dialog.open) {
      $(".err").textContent = error(data.error);
      $("#commit").disabled = false;
    } else if (!m.version)
      stage.innerHTML = `<div class="stack pad"><p>${error(data.error)}</p>${btn("refresh", "RefreshCw", t("Повторить", "Retry"))}${btn("folder:", "FolderOpen", "Core")}</div>`;
    else {
      if (action === "style" && page === "notifications") render();
      if (action === "style") {
        const sort = $("#sort");
        if (sort) {
          sort.value = ordering.mode(ordering.section());
          choices.sync(sort);
        }
        for (const key of ["theme", "lang"]) {
          const field = $("#" + key);
          if (field) {
            field.value = m[key];
            choices.sync(field);
          }
        }
      }
      toast(error(data.error), "error");
    }
    return;
  }
  if (action !== "read" && dialog.open) dialog.close();
  watch = data.watch;
  if (data.unchanged) return;
  const previous = m;
  m = data.patch ? { ...m, ...data.patch } : data.view;
  motion.apply(m.motion !== false);
  if (previous.theme && previous.theme !== m.theme) motion.palette();
  const section = ordering.section();
  const reordered = ordering.mode(section, previous) !== ordering.mode(section);
  if (
    !dialog.open &&
    (affectsPage(previous, m) || (reordered && page !== "messages"))
  )
    render();
  else if (!dialog.open && reordered && $("#sort")) {
    $("#sort").value = ordering.mode(section);
    choices.sync($("#sort"));
    inbox.reorder();
  }
  if (previous.theme !== m.theme) {
    document.documentElement.classList.toggle("light", m.theme === "light");
    const themeButton = $(".header [data-act='theme']");
    if (themeButton)
      themeButton.innerHTML = icon(m.theme === "dark" ? "Sun" : "Moon");
    if (previous.theme) motion.spin(themeButton, 140);
    if ($("#theme")) {
      $("#theme").value = m.theme;
      choices.sync($("#theme"));
    }
  }
  if (action === "setup")
    toast(
      t(
        "Настройки сохранены. Можно запускать бота.",
        "Setup complete. You can start the bot.",
      ),
    );
  else if (msg)
    toast(typeof msg === "function" ? msg(data.applied) : msg, "done");
});
function run(action = "read", data = {}, msg = "") {
  if (pending && !pending.silent) return;
  pending = {
    id: ++seq,
    action,
    msg,
    silent: action === "read" && !!data.silent,
  };
  const targetVersion =
    action === "stock" && data.edit
      ? m.stock.find((r) => r.name === data.name)?.version
      : m.versions?.[action];
  if (!data.silent) document.body.setAttribute("aria-busy", "true");
  if (dialog.open) $("#commit").disabled = true;
  cxhBridge.postMessage({
    id: seq,
    action,
    data: { revision: m.revision, watch, targetVersion, ...data },
  });
}
const empty = (k, title, body, button = "") =>
  `<div class="empty">${badge(k)}<h3>${title}</h3><p>${body}</p>${button}</div>`;
const panel = (title, body, a) =>
  `<section class="panel"><div class="between panelhead"><h2>${title}</h2>${btn("page:" + a, "ChevronRight", t("Все", "View all"), "lite")}</div>${body}</section>`;
const toggle = (on) => `<span class="toggle ${on ? "on" : ""}"></span>`;
function flags(short = false) {
  return (
    '<div class="entries">' +
    Object.entries(features())
      .slice(0, short ? 4 : 8)
      .map(
        ([id, [k, title, hint]]) =>
          `<button class="entry feature" data-act="flag:${id}" role="switch" aria-checked="${m.flags[id]}">${icon(k)}<span class="grow"><strong>${title}</strong>${short ? "" : "<small>" + hint + "</small>"}</span>${toggle(m.flags[id])}</button>`,
      )
      .join("") +
    "</div>"
  );
}
const states = () => ({
  local: t("На устройстве", "On device"),
  stopped: m.configured
    ? t("Бот остановлен", "Bot stopped")
    : t("Не настроен", "Not configured"),
  active: t("Бот запущен", "Bot running"),
  failed: t("Запуск прерван", "Launch interrupted"),
  waiting: t("Запуск…", "Starting…"),
  stopping: t("Остановка…", "Stopping…"),
});
function home() {
  const active = m.status === "active";
  const identity = m.configured
    ? sales.slot("identity")
    : `<h2>${t("Подключите магазин", "Connect your shop")}</h2><p>${t(
        "Настройте FunPay и Telegram, чтобы запустить бота на этом компьютере.",
        "Set up FunPay and Telegram to run your bot on this PC.",
      )}</p>`;
  const action = active
    ? btn(
        "page:messages",
        "MessageSquareText",
        t("Сообщения", "Messages"),
        "primary",
      ) +
      btn("stop", "SquareStop", t("Остановить", "Stop"), "secondary stop-bot")
    : m.running
      ? btn("page:logs", "Terminal", t("Журнал", "Logs"), "primary")
      : m.configured
        ? btn("start", "Play", t("Запустить бота", "Start bot"), "primary")
        : btn("setup", "Plus", t("Настроить бота", "Set up bot"), "primary");
  const stats = [
    [
      "stock",
      t("На складе", "In stock"),
      m.stock.reduce((s, x) => s + x.count, 0),
    ],
    ["delivery", t("Правила выдачи", "Delivery rules"), m.delivery.length],
    ["reply", t("Автоответы", "Auto-replies"), m.replies.length],
  ];
  return `<section class="hero"><div class="mascot" aria-hidden="true"></div><div class="intro"><span class="state ${m.status}"><span class="dot"></span>${states()[m.status]}</span>${identity}<div class="actions">${action}${active ? "" : btn("folder:", "FolderOpen", t("Папка данных", "Data folder"), "secondary")}</div></div></section>
 ${m.configured ? sales.slot("summary") : ""}
 <div class="split">${panel(pages().flags[1], flags(true), "flags")}${panel(t("Последние заказы", "Recent orders"), m.configured ? sales.slot("recent") : noOrders(), "orders")}</div>
 <div class="panel strip">${stats.map(([a, title, n]) => `<button data-act="page:${a}">${badge(pages()[a][0])}<span><small>${title}</small><b>${n}</b></span><span class="arrow">${icon("ChevronRight", 16)}</span></button>`).join("")}</div>`;
}
const noOrders = () =>
  empty(
    "Receipt",
    t("Заказов пока нет", "No orders yet"),
    t(
      "Здесь появятся заказы, которые обработает бот.",
      "Orders processed by the bot will appear here.",
    ),
  );
function orderLabel(code) {
  const values = {
    PAID: t("Оплачен", "Paid"),
    PARTIALLY_REFUNDED: t("Частичный возврат", "Partial refund"),
    UNPAID: t("Не оплачен", "Unpaid"),
    OTHER: t("Другие", "Other"),
    CLOSED: t("Завершён", "Closed"),
    REFUNDED: t("Возврат", "Refunded"),
    UNKNOWN: t("Нет статуса", "Unknown"),
    accepted: t("Принят", "Accepted"),
    reserved: t("Зарезервировано", "Reserved"),
    sending: t("Отправка", "Sending"),
    sent: t("Выдано", "Delivered"),
    review: t("Проверить выдачу", "Needs review"),
    failed: t("Ошибка выдачи", "Failed"),
    resolved: t("Решено", "Resolved"),
  };
  return Object.hasOwn(values, code) ? values[code] : code;
}
function order(r, i) {
  return `<button class="entry" data-index="${i}" data-row="${esc(r.seller)}-${esc(r.id)}" data-act="order:${i}">${badge("Receipt")}<span class="grow"><strong>#${esc(r.id)}</strong><small>${date(r.updated)}</small></span><span class="right">${esc(orderLabel(r.status))}<small>${esc(orderLabel(r.native))}</small></span>${icon("ChevronRight", 16)}</button>`;
}
function folder(dir) {
  if (deviceApp) return "";
  return btn("folder:" + dir, "FolderOpen", t("Открыть папку", "Open folder"));
}
function toolbar(text, actions = "") {
  return `<div class="between listhead"><p>${text}</p><div class="actions">${actions}</div></div>`;
}
function levelStyle(code) {
  return {
    INFO: ["Info", "accent", t("Информация", "Info")],
    WARNING: ["TriangleAlert", "warn", t("Предупреждение", "Warning")],
    ERROR: ["CircleAlert", "risk", t("Ошибка", "Error")],
    CRITICAL: ["SquareStop", "risk", t("Критическая", "Critical")],
  }[code];
}
function severity(code, showLabel = true) {
  const [glyph, color, label] = levelStyle(code);
  return `<span class="severity ${color}">${icon(glyph, 17)}${showLabel ? label : ""}</span>`;
}
function listTools(items, options) {
  const logs = page === "logs";
  const terms = {
    orders: t("Поиск по заказам", "Search orders"),
    logs: t("Поиск по журналу", "Search logs"),
    stock: t("Найти файл", "Find a file"),
    delivery: t("Найти правило или лот", "Find a rule or lot"),
    reply: t("Поиск по командам и ответам", "Search commands and replies"),
    plugins: t("Поиск плагинов", "Search plugins"),
  };
  const filterName = logs
    ? t("Уровень события", "Event level")
    : t("Статус заказа", "Order status");
  const all = logs
    ? t("Все уровни", "All levels")
    : t("Все статусы", "All statuses");
  const counts = new Map();
  for (const key of options) counts.set(key, (counts.get(key) || 0) + 1);
  const levels = logs
    ? ["INFO", "WARNING", "ERROR", "CRITICAL"].filter((k) => counts.has(k))
    : [...counts.keys()];
  return `<div class="list-tools">
    <div class="query-box">${icon("Search", 18)}
    <input id="query" type="search" autocomplete="off" placeholder="${terms[page]}" aria-label="${terms[page]}">
    ${sq("clear-search", "X", t("Очистить поиск", "Clear search"))}
    <span id="matches" role="status"></span></div>
    ${options.length ? `<select id="filter" aria-label="${filterName}"><option value="" data-count="${items.length}">${all}</option>${levels.map((k) => `<option value="${esc(k)}" data-count="${counts.get(k)}">${esc(logs ? levelStyle(k)[2] : orderLabel(k))}</option>`).join("")}</select>` : ""}
    ${ordering.picker()}
  </div>`;
}
function logLine([stamp, level, message], index, previous) {
  const day = stamp.slice(0, 10),
    time = stamp.slice(11, 19);
  const when = new Date(day + "T12:00:00");
  const label = Number.isFinite(when.getTime())
    ? when.toLocaleDateString(t("ru-RU", "en-GB"), {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : day;
  const header =
    !previous || previous[0].slice(0, 10) !== day
      ? `<div class="day-head" data-day="${esc(day)}"><span>${esc(label)}</span><span>${t("Уровень", "Level")}</span><span>${t("Событие", "Event")}</span></div>`
      : "";
  return (
    header +
    `<div class="entry log" data-index="${index}"><time datetime="${esc(stamp.replace(" ", "T"))}" aria-label="${esc(stamp)}">${esc(time)}</time>
    ${severity(level)}<span class="grow">${esc(message)}</span></div>`
  );
}
function content() {
  if (deviceApp && !["stock","reply","delivery"].includes(page)) return deviceApp.layout();
  if (page === "home") return home();
  if (page === "messages") return inbox.layout();
  if (page === "catalog") return catalog.layout();
  if (page === "notifications") return notifications.layout();
  if (sales.remote()) return sales.orders();
  if (page === "settings")
    return `${connections.layout()}<section class="panel pad stack"><h2>${t("Интерфейс", "Interface")}</h2><div class="pair"><label>${t("Язык", "Language")}<select id="lang"><option value="ru">Русский</option><option value="en" ${m.lang === "en" ? "selected" : ""}>English</option></select></label><label>${t("Оформление", "Appearance")}<select id="theme"><option value="dark">${t("Тёмное", "Dark")}</option><option value="light" ${m.theme === "light" ? "selected" : ""}>${t("Светлое", "Light")}</option></select></label></div>${motion.preference()}<div class="actions">${btn("page:notifications", "Bell", t("Уведомления и звуки", "Notifications and sounds"))}</div></section>
 ${desktopUpdates.layout()}
 <section class="panel pad stack"><h2>FunPay · ${states()[m.status]}</h2><p>${esc(m.root)}</p><div class="actions">${folder("")}${btn("folder:configs", "Settings2", t("Конфигурация", "Configuration"))}${!m.configured && !m.running ? btn("setup", "Plus", t("Настроить бота", "Set up bot"), "primary") : ""}</div><p>${t("Настройки аккаунта находятся в configs. Не передавайте файлы настроек или резервные копии другим людям. Закрытие панели не останавливает бота.", "Account settings are in configs. Keep configuration and backups private. Closing this window leaves the bot running.")}</p></section>`;
  if (page === "flags")
    return (
      toolbar(
        !m.configured
          ? t(
              "Для включения функций настройте бота.",
              "Set up the bot to enable features.",
            )
          : m.live
            ? t(
                "Изменения применяются сразу.",
                "Changes take effect immediately.",
              )
            : m.running
              ? t("Подключаемся к ядру…", "Connecting to the bot…")
              : t(
                  "Настройки сохраняются для следующего запуска.",
                  "Settings are saved for the next launch.",
                ),
      ) +
      '<section class="panel">' +
      flags() +
      "</section>" +
      templates.layout()
    );
  if (page === "backups")
    return `<section class="panel pad stack">${badge("Archive")}<h2>${m.backup ? "backup.zip · " + date(m.backup) : t("Копий пока нет", "No backups yet")}</h2><p>${t("Архив хранится в папке Core и может содержать личные данные. Для проверки читаемости архива нажмите «Проверить».", "The archive in Core may contain private data. Use Verify to check archive integrity.")}</p><div class="actions">${btn("backup", "Save", t("Создать копию", "Create backup"), "primary")}${m.backup ? btn("verify", "ShieldCheck", t("Проверить", "Verify")) : ""}${folder("")}</div></section>`;
  const text = {
    stock: t(
      "Одна строка в файле — одна единица товара.",
      "One item per line in each file.",
    ),
    orders: t(
      "До 200 последних заказов из локальной истории.",
      "Up to 200 recent orders from local history.",
    ),
    logs: t(
      "До 150 последних записей. Часть строк скрыта для конфиденциальности.",
      "Up to 150 recent entries. Some lines are hidden for privacy.",
    ),
    delivery: t(
      "Выдача по названию лота после оплаты.",
      "Match a paid lot to a delivery message.",
    ),
    reply: t(
      "Команды и ответы для чата FunPay.",
      "Chat commands and responses for FunPay.",
    ),
    plugins: t(
      "Загруженные плагины можно включать и выключать во время работы.",
      "You can switch loaded plugins on and off while the bot is running.",
    ),
  };
  const dirs = { stock: "storage/products", plugins: "plugins", logs: "logs" };
  const add = {
    stock: t("Новый файл", "New file"),
    reply: t("Добавить ответ", "Add reply"),
    delivery: t("Добавить правило", "Add rule"),
  };
  const actions =
    (dirs[page] ? folder(dirs[page]) : "") +
    (add[page]
      ? btn(
          page,
          { stock: "FilePlus", reply: "MailPlus", delivery: "Plus" }[page],
          add[page],
          "primary",
        )
      : "");
  const before =
    (page === "orders" ? sales.tabs() : "") + toolbar(text[page], actions);
  const items = m[page === "reply" ? "replies" : page];
  if (!items.length) {
    const none = {
      stock: [
        t("Склад пуст", "Inventory empty"),
        t(
          "Создайте файл товаров и свяжите его с правилом выдачи.",
          "Create a product file and link it to a delivery rule.",
        ),
      ],
      reply: [
        t("Ответов пока нет", "No replies yet"),
        t("Добавьте команду, например !help.", "Add a command such as !help."),
      ],
      delivery: [
        t("Нет правил выдачи", "No delivery rules"),
        t(
          "Добавьте сообщение или выберите товар со склада.",
          "Add a message or select an inventory file.",
        ),
      ],
      logs: [
        t("Нет записей", "No entries"),
        t(
          "Здесь появятся события из logs/log.log.",
          "Events from logs/log.log will appear here.",
        ),
      ],
      plugins: [
        t("Плагины не найдены", "No plugins found"),
        t(
          "Поместите файлы .py в папку plugins.",
          "Place .py files in the plugins folder.",
        ),
      ],
    };
    return (
      before +
      '<section class="panel">' +
      (page === "orders"
        ? noOrders()
        : empty(pages()[page][0], ...none[page])) +
      "</section>"
    );
  }
  const options =
    page === "orders"
      ? items.map((i) => i.status)
      : page === "logs"
        ? items.map((i) => i[1])
        : [];
  return (
    before +
    listTools(items, options) +
    `<section class="panel ${page === "logs" ? "journal" : ""}"><div class="entries" id="results">${ordering
      .indices(page, items)
      .map((i, position, ids) => {
        const r = items[i];
        if (page === "orders") return order(r, i);
        if (page === "logs") return logLine(r, i, items[ids[position - 1]]);
        const plugin = page === "plugins",
          stock = page === "stock";
        const hint = plugin
          ? [r.file, r.version].filter(Boolean).join(" · ")
          : stock
            ? t("Остаток", "In stock") + " · " + r.count
            : r.file || t("Текстовое сообщение", "Text message");
        const status = stock
          ? icon("Plus")
          : plugin
            ? !r.uid
              ? t("Нет UUID", "No UUID")
              : toggle(r.enabled)
            : `<span class="tiny ${r.enabled ? "good" : "muted"}">${r.enabled ? t("Вкл", "On") : t("Выкл", "Off")}</span>${icon("Pencil", 18)}`;
        return `<button class="entry" data-index="${i}" data-row="${esc(r.file && plugin ? r.file : r.name)}" data-act="${page}:${i}" ${plugin && !r.uid ? "disabled" : ""}>${badge(pages()[page][0])}<span class="grow"><strong>${esc(r.title || r.name)}</strong><small>${esc(hint)}</small></span>${status}</button>`;
      })
      .join(
        "",
      )}</div><div id="nomatch" class="empty" hidden>${icon("Search", 24)}<h3>${t("Совпадений нет", "No matches")}</h3>${btn("reset-filter", "RefreshCw", t("Сбросить фильтры", "Reset filters"), "lite")}</div></section>`
  );
}
function filter() {
  const input = $("#query");
  if (!input) return;
  if (sales.remote()) return sales.filterRows();
  const query = input.value.toLocaleLowerCase().trim();
  const level = $("#filter")?.value;
  const entries = document.querySelectorAll("#results .entry");
  const dates = new Set();
  let count = 0;
  entries.forEach((el) => {
    const i = Number(el.dataset.index);
    const row =
      page === "logs" ? m.logs[i] : page === "orders" ? m.orders[i] : null;
    const code = page === "logs" ? row[1] : row?.status;
    const content =
      page === "logs"
        ? row.join(" ")
        : page === "reply"
          ? m.replies[i].text
          : page === "delivery"
            ? m.delivery[i].text
            : row?.status || "";
    if (query && !el._search)
      el._search = (el.textContent + " " + content).toLocaleLowerCase();
    const hidden = !!(
      (level && level !== code) ||
      (query && !el._search.includes(query))
    );
    if (el.hidden !== hidden) el.hidden = hidden;
    if (el.hidden) return;
    if (page === "logs") dates.add(row[0].slice(0, 10));
    count++;
  });
  document
    .querySelectorAll("#results .day-head")
    .forEach((el) => (el.hidden = !dates.has(el.dataset.day)));
  $("#nomatch").hidden = count > 0;
  $(".list-tools [data-act='clear-search']").hidden = !input.value;
  $("#matches").textContent =
    query || level ? count + " / " + entries.length : String(count);
  $("#matches").setAttribute("aria-label", t("Найдено ", "Matches ") + count);
}
function render() {
  choices.close();
  const previousPage = document.body.dataset.page;
  const switches = previousPage === page ? motion.controls() : null;
  document.body.dataset.page = page;
  const activeKey = document.activeElement?.dataset?.act;
  const activeRow = document.activeElement?.dataset?.row;
  const activeId = document.activeElement?.id;
  const railScroll = $("#rail").scrollTop;
  const old = $("#query"),
    cursor = old && [
      old.selectionStart,
      old.selectionEnd,
      old.selectionDirection,
    ],
    textScroll = old?.scrollLeft,
    focus = old && document.activeElement === old,
    level = $("#filter")?.value;
  document.documentElement.lang = m.lang;
  document.documentElement.classList.toggle("light", m.theme === "light");
  const nav = Object.entries(pages()).map(([a, [k, title]]) =>
    btn(
      "page:" + a,
      k,
      title,
      a === page ? "current" : "",
      a === page ? 'aria-current="page"' : "",
    ),
  );
  const railMarkup = `<div class="brand row"><span class="brandmark" aria-hidden="true"></span><span>COXERHUB</span></div><nav>${deviceApp ? nav.slice(0, -1).join("") : nav.slice(0, 8).join("") + "<hr>" + nav.slice(8, -1).join("")}</nav><footer>${nav.at(-1)}<div class="build"><div class="build-state"><span class="dot ${m.status === "active" ? "good" : m.status === "failed" ? "risk" : "muted"}"></span>${esc(states()[m.status])}</div><span>${deviceApp ? "Python " : "Core v"}${esc(m.version)}</span></div></footer>`;
  if ($("#rail")._markup !== railMarkup) {
    $("#rail").innerHTML = railMarkup;
    $("#rail")._markup = railMarkup;
  }
  stage.innerHTML = `<div class="scrim" data-act="menu"></div><div class="wrap"><header class="between header"><div class="row">${sq("menu", "Menu", t("Меню", "Menu"), "hamb")}<h1>${pages()[page][1]}</h1></div><div class="actions"><time>${icon("Calendar", 16)}${new Date().toLocaleDateString(t("ru-RU", "en-GB"), { day: "numeric", month: "long", year: "numeric" })}</time>${sq("refresh", "RefreshCw", t("Обновить", "Refresh"))}${sq("theme", m.theme === "dark" ? "Sun" : "Moon", t("Сменить тему", "Switch theme"), "theme")}</div></header>
 <div class="stack">${content()}</div>${motion.dock()}</div>`;
  $(".hamb").setAttribute(
    "aria-expanded",
    String(document.body.classList.contains("menu")),
  );
  $(".hamb").setAttribute("aria-controls", "rail");
  $("#rail").scrollTop = railScroll;
  desktopUpdates.mark();
  if (!deviceApp) {
    notifications.mount();
    connections.paint();
  }
  choices.mount(stage);
  inbox.mount();
  if (!deviceApp) sales.mount();
  else deviceApp.mount();
  catalog.mount();
  if ($("#query") && old) {
    const replacement = $("#query");
    old.placeholder = replacement.placeholder;
    old.setAttribute("aria-label", replacement.getAttribute("aria-label"));
    replacement.replaceWith(old);
    if (
      $("#filter") &&
      level &&
      [...$("#filter").options].some((opt) => opt.value === level)
    )
      $("#filter").value = level;
    choices.sync($("#filter"));
    if (focus) old.focus({ preventScroll: true });
    old.setSelectionRange(...cursor);
    old.scrollLeft = textScroll;
  }
  filter();
  if (activeKey) {
    const selector = activeRow
      ? `[data-row="${CSS.escape(activeRow)}"]`
      : `[data-act="${CSS.escape(activeKey)}"]`;
    document.querySelector(selector)?.focus({ preventScroll: true });
  }
  if (activeId?.endsWith("-toggle") || activeId === "volume")
    document.getElementById(activeId)?.focus({ preventScroll: true });
  motion.section(previousPage);
  motion.changed(switches);
}
function sheet(title, body, ok, fn) {
  submit = fn;
  dialog.innerHTML = `<form novalidate class="sheet stack"><div class="between"><h2 id="modal-title">${esc(title)}</h2>${sq("close", "X", t("Закрыть", "Close"))}</div>${body}<div class="err" role="alert"></div><div class="foot">${fn ? btn("close", "", t("Отмена", "Cancel")) : ""}<button type="submit" class="primary" id="commit">${esc(ok || t("Готово", "Done"))}</button></div></form>`;
  dialog.setAttribute("aria-labelledby", "modal-title");
  choices.mount(dialog);
  dialog.showModal();
}
const saved = (applied) =>
  applied ? t("Применено", "Applied") : t("Сохранено", "Saved");
function edit(a, i) {
  const stock = a === "stock",
    delivery = a === "delivery",
    editing = i !== undefined;
  const r = editing ? m[a === "reply" ? "replies" : a][i] : { enabled: true };
  const title = stock
    ? editing
      ? t("Пополнить склад", "Add stock")
      : t("Новый файл", "New file")
    : delivery
      ? editing
        ? t("Правило выдачи", "Delivery rule")
        : t("Новое правило выдачи", "New delivery rule")
      : editing
        ? t("Автоответ", "Auto-reply")
        : t("Новый автоответ", "New auto-reply");
  const label = stock
    ? t("Имя файла", "File name")
    : delivery
      ? t("Название лота", "Lot name")
      : t("Команда", "Command");
  sheet(
    title,
    `<label>${label}<input id="name" maxlength="${stock ? 90 : 120}" required ${editing ? "readonly" : "autofocus"} value="${esc(r.name)}" placeholder="${stock ? "items.txt" : delivery ? t("Как на FunPay", "As on FunPay") : "!help"}"></label>
 ${delivery ? `<label>${t("Товар со склада", "Inventory file")}<select id="file"><option value="">${t("Только сообщение", "Message only")}</option>${m.stock.map((f) => `<option ${f.name === r.file ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select><small>${t("Для выдачи из файла вставьте $product в текст.", "Insert $product into your message for file delivery.")}</small></label>` : ""}
 <label>${stock ? t("Новые товары, по одному в строке", "New items, one per line") : t("Сообщение", "Message")}<textarea id="text" required maxlength="${stock ? 250000 : 3000}" ${editing ? "autofocus" : ""}>${esc(r.text)}</textarea></label>
 ${stock ? "" : `<label class="check"><input type="checkbox" id="enabled" ${r.enabled ? "checked" : ""}><span class="tick">${icon("Check", 16)}</span>${t("Правило включено", "Rule enabled")}</label><div class="preview"><small>${t("Предпросмотр без отправки", "Preview only")}</small><div class="detail" id="preview"></div></div>`}`,
    t("Сохранить", "Save"),
    () => {
      const data = {
        edit: editing,
        name: $("#name").value,
        text: $("#text").value,
        enabled: !!$("#enabled")?.checked,
        file: $("#file")?.value || "",
      };
      if (!data.name.trim() || !data.text.trim()) {
        const missing = !data.name.trim() ? $("#name") : $("#text");
        missing.setAttribute("aria-invalid", "true");
        missing.focus();
        $(".err").textContent = !data.name.trim()
          ? t("Заполните поле «", "Enter ") +
            label +
            (m.lang === "ru" ? "»." : ".")
          : stock
            ? t("Добавьте хотя бы один товар.", "Add at least one item.")
            : t("Введите текст сообщения.", "Enter a message.");
        return;
      }
      run(a, data, saved);
    },
  );
  preview();
}
function preview() {
  if ($("#preview"))
    $("#preview").textContent = $("#text").value.replaceAll(
      "$product",
      t("[пример товара]", "[sample item]"),
    );
}
const prompts = () => ({
  start: [
    t("Запустить бота?", "Start bot?"),
    t(
      "Ядро подключится к FunPay и запустит включённые функции и плагины. Возможны реальные сообщения, выдачи и обновления профиля. Закрытие панели не остановит бота.",
      "The bot will connect to FunPay and run enabled features and plugins. Messages, deliveries and profile changes may go live. Closing the panel leaves the bot running.",
    ),
    t("Запустить", "Start"),
  ],
  stop: [
    t("Остановить бота?", "Stop bot?"),
    t(
      "Обработка новых заказов и сообщений приостановится.",
      "New orders and messages will no longer be processed.",
    ),
    t("Остановить", "Stop"),
  ],
  backup: [
    t("Создать резервную копию?", "Create backup?"),
    t(
      "Текущий архив backup.zip будет заменён. Храните его в безопасном месте.",
      "This replaces backup.zip. Keep your archive in a safe place.",
    ),
    t("Создать", "Create"),
  ],
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!pending) submit ? submit() : dialog.close();
});
dialog.addEventListener("cancel", (e) => {
  if (choices.active()) {
    e.preventDefault();
    choices.close();
    return;
  }
  if (pending) e.preventDefault();
});
dialog.addEventListener("close", () => {
  if (dialog.open) return;
  choices.close();
  dialog.innerHTML = "";
  dialog.className = "";
  submit = null;
});
document.addEventListener("input", (e) => {
  if (e.target.matches("[aria-invalid]")) {
    e.target.removeAttribute("aria-invalid");
    if (dialog.open) $(".err").textContent = "";
  }
  if (e.target.id === "query") filter();
  if (e.target.id === "text") preview();
});
document.addEventListener("change", (e) => {
  if (e.target.id === "filter") filter();
  if (e.target.id === "sort") {
    const section = ordering.section(),
      mode = e.target.value;
    if (mode !== ordering.mode(section))
      run("style", { lang: m.lang, theme: m.theme, sort: { section, mode } });
  }
  if (["theme", "lang"].includes(e.target.id))
    run("style", { lang: $("#lang").value, theme: $("#theme").value });
});
matchMedia("(max-width:950px)").addEventListener("change", () => {
  document.body.classList.remove("menu");
  if ($(".wrap")) $(".wrap").inert = false;
  $(".hamb")?.setAttribute("aria-expanded", "false");
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.body.classList.contains("menu")) {
    document.body.classList.remove("menu");
    $(".wrap").inert = false;
    $(".hamb").setAttribute("aria-expanded", "false");
    $(".hamb").focus();
  }
  if (e.key === "Escape" && e.target.id === "query" && e.target.value) {
    e.preventDefault();
    e.target.value = "";
    filter();
  }
  if (
    e.ctrlKey &&
    (e.code === "KeyF" || e.key.toLowerCase() === "f") &&
    !dialog.open &&
    $("#query") &&
    !document.body.classList.contains("menu")
  ) {
    e.preventDefault();
    choices.close();
    $("#query").focus();
    $("#query").select();
  }
});
document.addEventListener("click", (e) => {
  const quick = e.target.closest("[data-quick]")?.dataset.quick;
  const action = quick
    ? quick === "menu"
      ? "menu"
      : "page:" + quick
    : e.target.closest("[data-act]")?.dataset.act;
  if (!action || e.detail > 1) return;
  if (pending?.silent) pending = null;
  if (pending) return;
  const [a, i] = action.split(":");
  if (deviceApp && a === "device") return deviceApp.action(i);
  if (a === "menu") {
    const expanded = document.body.classList.toggle("menu");
    $(".wrap").inert = expanded;
    $(".hamb").setAttribute("aria-expanded", String(expanded));
    if (expanded) $("#rail .current")?.focus({ preventScroll: true });
    else $(".hamb").focus();
    return;
  }
  if (a === "clear-search" || a === "reset-filter") {
    $("#query").value = "";
    if (a === "reset-filter" && $("#filter")) {
      $("#filter").value = "";
      choices.sync($("#filter"));
    }
    filter();
    $("#query").focus();
    return;
  }
  if (a === "motion")
    return run("style", {
      lang: m.lang,
      theme: m.theme,
      motion: m.motion === false,
    });
  if (a === "refresh") motion.spin(e.target.closest("button"));
  if (a === "update") return desktopUpdates.command(i);
  if (a === "listing") return catalog.action(i);
  if (a === "template") return templates.edit(i);
  if (a === "refresh" && page === "catalog") return catalog.refresh();
  if (a === "connection") return connections.command(i);
  if (a === "notice") return notifications.command(i);
  if (a === "close") return dialog.close();
  if (a === "back") return showStep(step - 1);
  if (sales.action(a, i)) return;
  if (a === "page") {
    const fromMenu = document.body.classList.contains("menu");
    document.body.classList.remove("menu");
    $(".wrap").inert = false;
    $(".hamb").setAttribute("aria-expanded", "false");
    if (i === page) {
      if (quick)
        window.scrollTo({
          top: 0,
          behavior: motion.allowed() ? "smooth" : "instant",
        });
      if (fromMenu) $(".hamb").focus({ preventScroll: true });
      return;
    }
    if (i === "orders") sales.go();
    page = i;
    stage.replaceChildren();
    render();
    if (fromMenu) $(".hamb").focus({ preventScroll: true });
    window.scrollTo(0, 0);
    return;
  }
  if (a === "refresh" && page === "messages" && m.configured)
    return inbox.refresh(true);
  if (a === "refresh" && !deviceApp && sales.here()) {
    sales.refresh();
    return run("read");
  }
  if (a === "refresh")
    return run("read", {}, t("Данные обновлены", "Refreshed"));
  if (a === "theme")
    return run("style", {
      theme: m.theme === "dark" ? "light" : "dark",
      lang: m.lang,
    });
  if (a === "folder") return run("open", { folder: i });
  if (a === "verify")
    return run(a, {}, t("Проверка архива пройдена", "Archive verified"));
  if (a === "order") {
    const r = m.orders[i];
    return sheet(
      "#" + r.id,
      `<p>${t("Продавец", "Seller")} ${esc(r.seller)} · ${esc(orderLabel(r.status))}${r.native ? " · " + esc(orderLabel(r.native)) : ""}</p><small>${t("Статус FunPay", "FunPay status")} · ${esc(r.status || "—")}</small><p>${t("История заказа", "Order history")}</p><div>${r.history.map((h) => `<div class="order-step">${badge(["failed", "review"].includes(h.state) ? "CircleAlert" : "Check")}<strong>${esc(orderLabel(h.state))}</strong><small>${date(h.at)}</small></div>`).join("")}</div>`,
    );
  }
  if (["stock", "reply", "delivery"].includes(a)) return edit(a, i);
  if (a === "plugins")
    return run(
      "plugin",
      { uid: m.plugins[i].uid, on: !m.plugins[i].enabled },
      saved,
    );
  if (a === "flag" && m.configured)
    return run(a, { name: i, on: !m.flags[i] }, saved);
  if (a === "setup" || a === "flag") return startSetup();
  const operation = a;
  const [title, body, label] = prompts()[operation];
  sheet(title, "<p>" + body + "</p>", label, () =>
    run(
      operation,
      { lang: m.lang },
      operation === "backup" ? t("Копия создана", "Backup created") : "",
    ),
  );
});
setInterval(() => {
  if (
    m.running &&
    page !== "messages" &&
    !interacting() &&
    !pending &&
    !document.hidden
  )
    run("read", { silent: true });
}, 3500);
run();

let step = 0;
function setupMessages() {
  return {
    account: t(
      "Проверьте ключ магазина. Нужно 32 латинские буквы или цифры.",
      "Check your shop key. Use 32 letters or digits.",
    ),
    agent: t(
      "Введите одну строку латиницей или оставьте поле пустым.",
      "Use one ASCII line or leave it empty.",
    ),
    token: t(
      "Проверьте формат токена Telegram.",
      "Check your Telegram bot token format.",
    ),
    password: t(
      "Нужно от 12 символов, заглавная и строчная буквы и цифра. Максимум 72 байта.",
      "Use 12+ characters, upper and lower case and a number. Limit 72 bytes.",
    ),
    repeat: t("Пароли не совпадают.", "Passwords do not match."),
    username: t(
      "Имя бота должно начинаться с coxerhubfp и заканчиваться на bot.",
      "Your bot username must start with coxerhubfp and end in bot.",
    ),
    telegram: t(
      "Telegram не подтвердил бота. Проверьте токен, подключение и прокси.",
      "Telegram could not verify the bot. Check the token, connection and proxy.",
    ),
    tgProxy: t(
      "Проверьте адрес и доступность прокси Telegram.",
      "Check the Telegram proxy.",
    ),
    shopProxy: t(
      "Проверьте адрес и доступность прокси FunPay.",
      "Check the FunPay proxy.",
    ),
    timeout: t(
      "Время ожидания истекло. Проверьте подключение и повторите.",
      "Request timed out. Check your connection and retry.",
    ),
  };
}
function startSetup() {
  const optional = t("Необязательно", "Optional");
  const entry = (id, label, hint = "", max = 256, plain = false) =>
    `<label>${label}<input type="${plain ? "text" : "password"}" id="${id}" autocomplete="${plain ? "off" : "new-password"}" spellcheck="false" maxlength="${max}" placeholder="${id === "agent" || id.endsWith("Proxy") ? optional : ""}">${hint ? "<small>" + hint + "</small>" : ""}</label>`;
  const direct = t(
    "Для прямого подключения оставьте поля пустыми.",
    "Leave both fields empty for a direct connection.",
  );
  const example = t(
    "Формат адреса — 127.0.0.1:8080.",
    "Address example — 127.0.0.1:8080.",
  );
  const steps = [
    [
      "ShoppingBag",
      t("Магазин FunPay", "FunPay shop"),
      t(
        "Используйте только свой магазин. Ввод скрыт, программа не читает данные браузера.",
        "Use your own shop only. Input is masked. The app does not read browser data.",
      ),
      entry(
        "account",
        t("Ключ магазина", "Shop key") + " · golden_key",
        "",
        128,
      ) +
        entry(
          "agent",
          "User-Agent",
          t(
            "По умолчанию используется значение из CXH FP.",
            "Defaults to the CXH FP value.",
          ),
          1024,
          true,
        ),
    ],
    [
      "Send",
      t("Бот Telegram", "Telegram bot"),
      t(
        "Создайте своего бота в @BotFather. Для CXH FP его имя должно начинаться с coxerhubfp и заканчиваться на bot.",
        "Create your bot in @BotFather. The username must start with coxerhubfp and end in bot.",
      ),
      entry(
        "bot",
        t("Токен бота", "Bot token"),
        t(
          "Пример имени — coxerhubfp_shop_bot. Проверка пройдёт при сохранении.",
          "Example name — coxerhubfp_shop_bot. Verification runs when you save.",
        ),
      ),
    ],
    [
      "Lock",
      t("Доступ к панели", "Panel access"),
      t(
        "Придумайте отдельный пароль для управления через Telegram. Для него будет сохранён только хеш.",
        "Choose a separate password for Telegram management. Only its hash is stored.",
      ),
      entry(
        "password",
        t("Новый пароль", "New password"),
        t(
          "От 12 символов, буквы обоих регистров и цифра.",
          "At least 12 characters with both letter cases and a number.",
        ),
      ) + entry("repeat", t("Повторите пароль", "Confirm password")),
    ],
    [
      "Activity",
      t("Подключение", "Connection"),
      direct,
      entry("tgProxy", t("Прокси Telegram", "Telegram proxy"), example, 1024) +
        entry("shopProxy", t("Прокси FunPay", "FunPay proxy"), "", 1024),
    ],
    [
      "ShieldCheck",
      t("Проверьте настройки", "Review setup"),
      t(
        "При сохранении ядро проверит Telegram и указанные прокси. После сохранения обзор загрузит профиль и продажи FunPay.",
        "Saving checks Telegram and the selected proxies. After saving, the overview loads your FunPay profile and sales.",
      ),
      `<div class="preview stack" id="review"></div><small>${t("Ключ и токен будут храниться в локальном файле Core/configs/_main.cfg. Не передавайте этот файл и архивы другим людям.", "The key and token will be stored in Core/configs/_main.cfg. Keep this file and backups private.")}</small>`,
    ],
  ];
  dialog.className = "wizard";
  sheet(
    t("Настройка бота", "Bot setup"),
    `<div class="tracks">${steps.map(() => "<i></i>").join("")}</div>
 ${steps.map(([iconName, title, desc, form], i) => `<section class="stack step" hidden><div class="row">${badge(iconName)}<div><small>${t("Шаг", "Step")} ${i + 1} / 5</small><h2>${title}</h2></div></div><p>${desc}</p>${form}</section>`).join("")}`,
    "",
    nextStep,
  );
  $("form").autocomplete = "off";
  $(".foot").insertAdjacentHTML(
    "afterbegin",
    btn("back", "ArrowLeft", t("Назад", "Back"), "back"),
  );
  showStep(0);
}
function showStep(index) {
  const priorStep = step;
  step = index;
  document
    .querySelectorAll(".step")
    .forEach((el, i) => (el.hidden = i !== index));
  document
    .querySelectorAll(".tracks i")
    .forEach((el, i) => el.classList.toggle("filled", i <= index));
  $(".back").hidden = !index;
  $(".err").textContent = "";
  $("#commit").disabled = false;
  $("#commit").textContent =
    index === 4
      ? t("Проверить и сохранить", "Verify and save")
      : t("Далее", "Continue");
  dialog.querySelectorAll("button").forEach((b) => (b.disabled = false));
  if (index === 4) {
    const proxy = (id) =>
      $("#" + id).value.trim()
        ? t("Через прокси", "Use proxy")
        : t("Напрямую", "Direct");
    $("#review").innerHTML = [
      ["FunPay", proxy("shopProxy")],
      ["Telegram", proxy("tgProxy")],
      [t("Язык бота", "Bot language"), t("Русский", "English")],
    ]
      .map(
        ([k, v]) =>
          `<div class="between"><strong>${k}</strong><span>${v}</span></div>`,
      )
      .join("");
  }
  dialog.scrollTop = 0;
  motion.step(index, priorStep);
  ($(".step:not([hidden]) input") || $("#commit")).focus({
    preventScroll: true,
  });
}
function setupError(key) {
  const index =
    {
      account: 0,
      agent: 0,
      token: 1,
      telegram: 1,
      username: 1,
      password: 2,
      repeat: 2,
      tgProxy: 3,
      shopProxy: 3,
    }[key] ?? 4;
  showStep(index);
  $(".err").textContent = setupMessages()[key] || error(key);
  const field = { token: "bot", telegram: "bot", username: "bot" }[key] || key;
  const invalid = document.getElementById(field);
  invalid?.setAttribute("aria-invalid", "true");
  invalid?.focus();
  $(".err").scrollIntoView({ block: "nearest" });
}
function nextStep() {
  const value = (k) => $("#" + k).value.trim();
  if (step === 0) {
    if (!/^[a-zA-Z0-9]{32}$/.test(value("account")))
      return setupError("account");
    if (!/^[ -~]*$/.test(value("agent"))) return setupError("agent");
  } else if (
    step === 1 &&
    !/^\d{5,20}:[A-Za-z0-9_-]{30,80}$/.test(value("bot"))
  )
    return setupError("token");
  else if (step === 2) {
    const pass = value("password");
    if (
      [...pass].length < 12 ||
      new TextEncoder().encode(pass).length > 72 ||
      !/\p{Lu}/u.test(pass) ||
      !/\p{Ll}/u.test(pass) ||
      !/\p{Nd}/u.test(pass)
    )
      return setupError("password");
    if (pass !== value("repeat")) return setupError("repeat");
  } else if (step === 3) {
    for (const id of ["tgProxy", "shopProxy"]) {
      const proxy = value(id);
      if (
        proxy &&
        !/^(?:(?:https?|socks5h?):\/\/)?(?:[^:@\s]+:[^:@\s]+@)?(?:\d{1,3}\.){3}\d{1,3}:\d{1,5}$/.test(
          proxy,
        )
      )
        return setupError(id);
    }
  }
  if (step < 4) return showStep(step + 1);
  dialog.querySelectorAll("button").forEach((b) => (b.disabled = true));
  $("#commit").textContent = t("Проверяем…", "Checking…");
  run("setup", {
    lang: m.lang,
    ...Object.fromEntries(
      ["account", "agent", "bot", "password", "tgProxy", "shopProxy"].map(
        (k) => [k, value(k)],
      ),
    ),
  });
}
