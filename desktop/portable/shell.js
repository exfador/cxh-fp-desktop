"use strict";
if (!Object.hasOwn)
  Object.hasOwn = (v, k) => Object.prototype.hasOwnProperty.call(v, k);
if (!Array.prototype.at)
  Array.prototype.at = function (i) {
    return this[i < 0 ? i + this.length : i];
  };
const cxhBridge = new EventTarget();
window.cxhReceive = (message) => {
  const data = JSON.parse(
    new TextDecoder().decode(
      Uint8Array.from(atob(message), (c) => c.charCodeAt(0)),
    ),
  );
  cxhBridge.dispatchEvent(new MessageEvent("message", { data }));
};
cxhBridge.postMessage = (job) => {
  const api = window.CxhNative || window.webkit?.messageHandlers?.cxh;
  if (!api) throw Error("Missing device runtime");
  api.postMessage(JSON.stringify(job));
};
window.cxhBack = () => {
  if (choices.active()) {
    choices.close();
    return true;
  }
  if (dialog.open) {
    if (!pending) dialog.close();
    return true;
  }
  if (document.body.classList.contains("menu")) {
    $(".hamb").click();
    return true;
  }
  if (page !== "home") {
    $('[data-act="page:home"]').click();
    return true;
  }
  return false;
};
window.addEventListener("error", () => {
  if (!document.querySelector("#stage .loading")) return;
  document.querySelector("#stage").textContent =
    "Не удалось загрузить интерфейс. Обновите системный WebView. / Update the system WebView.";
});
if (!window.HTMLDialogElement || !document.querySelector("#dialog").showModal) {
  const modal = document.querySelector("#dialog");
  modal.showModal = () => {
    modal.open = true;
    modal.setAttribute("open", "");
    document.body.classList.add("device-modal");
  };
  modal.close = () => {
    modal.open = false;
    modal.removeAttribute("open");
    document.body.classList.remove("device-modal");
    modal.dispatchEvent(new Event("close"));
  };
}
const deviceApp = (() => {
  let scope = "sale",
    status = "",
    query = "",
    limit = 60;
  const pages = () => ({
    home: ["House", t("Обзор", "Overview")],
    ledger: ["Receipt", t("Заказы", "Orders")],
    stock: ["Package", t("Склад", "Inventory")],
    delivery: ["Truck", t("Автовыдача", "Delivery")],
    reply: ["MailCheck", t("Автоответы", "Auto-replies")],
    scripts: ["Zap", t("Сценарии", "Tasks")],
    settings: ["Settings", t("Настройки", "Settings")],
  });
  const names = () => ({
    paid: t("В работе", "Open"),
    closed: t("Завершён", "Completed"),
    refund: t("Возврат", "Refund"),
  });
  const label = (title, id, content) =>
    `<label>${title}<input id="${id}" maxlength="180" value="${esc(content || "")}"></label>`;
  const select = (title, id, choices, selected) =>
    `<label>${title}<select id="${id}">${Object.entries(choices)
      .map(
        ([v, s]) =>
          `<option value="${v}" ${v === selected ? "selected" : ""}>${s}</option>`,
      )
      .join("")}</select></label>`;
  const add = () =>
    btn(
      "device:new",
      "Plus",
      innerWidth <= 355
        ? t("Заказ", "Order")
        : t("Добавить заказ", "Add order"),
      "primary",
    );
  const records = (rows) =>
    rows.length
      ? `<div class="entries">${rows
          .map(
            (
              r,
            ) => `<button class="entry sale" data-act="device:id-${r.id}">${badge(r.side === "buy" ? "ShoppingBag" : "Receipt")}
 <span class="grow"><strong>${esc(r.title)}</strong><small>${esc([r.partner, date(r.created)].filter(Boolean).join(" · "))}</small></span>
 <span class="right"><strong>${sales.money(r.price, r.unit)}</strong><small class="${r.status === "closed" ? "CLOSED" : "PAID"}">${names()[r.status]}</small></span></button>`,
          )
          .join("")}</div>`
      : empty(
          "Receipt",
          t("Записей пока нет", "No entries"),
          t(
            "Добавьте заказ или измените поиск.",
            "Add an order or change your search.",
          ),
        );
  function header() {
    const total =
      Object.entries(m.report.totals)
        .map(([k, v]) => sales.money(v, k))
        .join(" · ") || "—";
    const count = m.stock.reduce((a, b) => a + b.count, 0);
    return `<section class="hero"><div class="mascot"></div><div class="intro"><span class="state active"><span class="dot"></span>${t("Локальный учёт", "Local workspace")}</span><h2>COXERHUB</h2>
 <p>${t("Завершённые продажи", "Completed sales")} · ${total}</p><div class="actions">${add()}${btn("page:scripts", "Zap", t("Сценарии", "Tasks"), "secondary")}</div></div></section>
 <div class="panel strip">${[
   ["paid", "Receipt", t("В работе", "Open"), m.report.paid],
   ["closed", "CircleCheck", t("Завершено", "Completed"), m.report.closed],
   ["stock", "Package", t("На складе", "In stock"), count],
 ]
   .map(
     ([p, k, label, v]) =>
       `<button data-act="${p === "stock" ? "page:stock" : "device:show-" + p}">${badge(k)}<span><small>${label}</small><b>${v}</b></span></button>`,
   )
   .join("")}</div>
 <div class="split"><section class="panel"><div class="panelhead between"><h2>${t("Последние заказы", "Recent orders")}</h2>${btn("device:show-", "ChevronRight", t("Все", "All"), "lite")}</div>${records(m.records.filter((row) => row.side === "sale").slice(0, 5))}</section>${checks()}</div>`;
  }
  function checks() {
    const issue = m.report;
    return `<section class="panel pad stack"><div class="between"><h2>${t("Контроль магазина", "Shop checks")}</h2>${badge("Activity")}</div>
   <div class="between"><span>${t("Открыты дольше 30 минут", "Sales open for 30 min or more")}</span><strong>${issue.waiting.length}</strong></div>
   <div class="between"><span>${t("Остаток до ", "Stock at or below ")}${m.threshold}</span><strong>${issue.low.length}</strong></div>
   ${issue.low.length ? `<small>${issue.low.slice(0, 5).map(esc).join(" · ")}</small>` : ""}
   <small>${m.lastCheck ? t("Последняя проверка · ", "Last check · ") + date(m.lastCheck) : t("Проверка ещё не запускалась", "Checks have not run yet")}</small>
   <div class="actions">${btn("device:check", "Activity", t("Проверить", "Check"))}${btn("device:threshold", "Settings2", t("Порог", "Threshold"), "lite")}</div></section>`;
  }
  function background() {
    return `<section class="panel pad stack"><div class="row"><div class="grow"><h2>${t("Фоновые проверки", "Background checks")}</h2>
 <small>${t("Сценарии Python проверяют локальные заказы и остатки. На телефоне время запуска определяет система. На компьютере оставьте приложение открытым или свёрнутым.", "Python tasks check local orders and inventory. Mobile devices choose the run time. On desktop keep the window open or minimized.")}</small></div>
 <button class="notice-switch" role="switch" aria-checked="${m.background}" aria-label="${t("Фоновые проверки", "Background checks")}" data-act="device:bg">${toggle(m.background)}</button></div></section>`;
  }
  function ledgerControls() {
    const order = {
      recent: t("Сначала новые", "Newest first"),
      oldest: t("Сначала старые", "Oldest first"),
      "price-desc": t("Сначала дороже", "Highest price"),
      "price-asc": t("Сначала дешевле", "Lowest price"),
      "buyer-asc": t("По имени А–Я", "Name A–Z"),
      "buyer-desc": t("По имени Я–А", "Name Z–A"),
      active: t("Сначала в работе", "In progress first"),
    };
    return `<div class="ledger-controls">
      ${select(t("Статус", "Status"), "ledger-status", { "": t("Все статусы", "All statuses"), ...names() }, status)}
      ${select(t("Сортировка", "Sort by"), "ledger-order", order, ordering.mode("sales"))}
    </div>`;
  }
  function layout() {
    if (page === "home") return header();
    if (page === "ledger")
      return `<div class="between order-switch"><div class="range">${["sale", "buy"].map((v) => btn("device:" + v, v === "sale" ? "Receipt" : "ShoppingBag", v === "sale" ? t("Продажи", "Sales") : t("Мои покупки", "My purchases"), "", `aria-pressed="${scope === v}"`)).join("")}</div>${add()}</div><input id="ledger-find" type="search" value="${esc(query)}" aria-label="${t("Поиск по названию, нику или параметрам", "Search by name, username or attributes")}" placeholder="${t("Товар, ник или параметры", "Item, username or details")}">${ledgerControls()}<section class="panel" id="ledger-list"></section>`;
    if (page === "scripts")
      return (
        background() +
        checks() +
        `<p>${t("Шаблоны сохраняются на устройстве. Автоматическая отправка через FunPay пока недоступна.", "Templates are stored on this device. Automatic sending through FunPay is not available yet.")}</p>` +
        templates.layout()
      );
    if (page === "settings")
      return (
        `<section class="panel stack pad"><h2>COXERHUB · 1.2.0</h2><p>${t("Автономная предварительная версия. Заказы заносятся вручную. Синхронизация с FunPay и Telegram не подключена.", "Standalone preview. Add orders manually. FunPay and Telegram sync is not connected.")}</p><small>Python ${esc(m.version)}</small><div class="pair">${select(t("Язык", "Language"), "lang", { ru: "Русский", en: "English" }, m.lang)}${select(t("Оформление", "Appearance"), "theme", { dark: t("Тёмное", "Dark"), light: t("Светлое", "Light") }, m.theme)}</div>${motion.preference()}</section>` +
        background()
      );
    return "";
  }
  function mount() {
    const input = $("#ledger-find");
    if (!input) return;
    const draw = () => {
      query = input.value;
      const text = query.toLocaleLowerCase().trim();
      const items = m.records.filter(
        (r) =>
          r.side === scope && (!status || r.status === status) &&
          [r.title, r.partner, r.details]
            .join(" ")
            .toLocaleLowerCase()
            .includes(text),
      );
      const sorted = ordering.sorted(
        "sales",
        items.map((record) => ({
          record,
          buyer: record.partner,
          currency: record.unit,
          cents: Number(record.price.replace(".", "")),
          status: record.status.toUpperCase(),
        })),
      );
      $("#ledger-list").innerHTML =
        records(sorted.slice(0, limit).map((item) => item.record)) +
        (items.length > limit
          ? btn("device:more", "ChevronDown", t("Ещё", "More"))
          : "");
    };
    $("#ledger-status").onchange = (event) => {
      status = event.target.value;
      limit = 60;
      draw();
    };
    $("#ledger-order").onchange = (event) => {
      limit = 60;
      run("style", { sort: { section: "sales", mode: event.target.value } });
    };
    input.oninput = () => {
      limit = 60;
      draw();
    };
    draw();
  }
  function record(r) {
    const row = r || { side: scope, status: "paid", unit: "RUB" };
    sheet(
      r ? t("Заказ", "Order") : t("Новый заказ", "New order"),
      `<div class="pair">${select(t("Тип", "Type"), "kind", { sale: t("Продажа", "Sale"), buy: t("Покупка", "Purchase") }, row.side)}${select(t("Статус", "Status"), "state", names(), row.status)}</div>
 ${label(t("Название", "Title"), "item", row.title)}${label(t("Контрагент", "Customer or seller"), "partner", row.partner)}
 <div class="pair"><label>${t("Сумма", "Amount")}<input id="amount" inputmode="decimal" maxlength="15" value="${esc(row.price || "")}"></label>${select(t("Валюта", "Currency"), "unit", { RUB: "RUB", USD: "USD", EUR: "EUR" }, row.unit)}</div>
 <label>${t("Ник, сервер, количество и другие параметры", "Character, server, quantity and other details")}<textarea id="details" maxlength="800" rows="3">${esc(row.details || "")}</textarea></label>
 ${r ? btn("device:remove-" + row.id, "X", t("Удалить запись", "Delete entry"), "lite") : ""}`,
      t("Сохранить", "Save"),
      () => {
        if (!$("#item").value.trim()) {
          $(".err").textContent = t("Введите название.", "Enter a title.");
          return;
        }
        scope = $("#kind").value;
        if (status && status !== $("#state").value) status = "";
        query = "";
        run(
          "record",
          {
            id: row.id,
            title: $("#item").value,
            price: $("#amount").value,
            unit: $("#unit").value,
            status: $("#state").value,
            side: scope,
            details: $("#details").value,
            partner: $("#partner").value,
          },
          saved,
        );
      },
    );
    $("#item")?.focus({ preventScroll: true });
  }
  function action(key) {
    if (key.startsWith("show-")) {
      scope = "sale";
      status = key.slice(5);
      query = "";
      limit = 60;
      $('[data-act="page:ledger"]').click();
      return;
    }
    if (key === "new") return record();
    if (key.startsWith("id-"))
      return record(m.records.find((r) => r.id === Number(key.slice(3))));
    if (key.startsWith("remove-")) {
      const id = Number(key.slice(7));
      const b = $('[data-act="device:' + key + '"]');
      if (b.dataset.confirm) return run("removeRecord", { id }, saved);
      b.dataset.confirm = "1";
      b.textContent = t("Подтвердить удаление", "Confirm deletion");
      return;
    }
    if (key === "threshold")
      return sheet(
        t("Порог остатка", "Stock threshold"),
        `<label>${t("Количество", "Quantity")}<input type="number" id="threshold" min="0" max="9999" value="${m.threshold}"></label>`,
        t("Сохранить", "Save"),
        () => run("threshold", { value: $("#threshold").valueAsNumber }, saved),
      );
    if (key === "check")
      return run("check", {}, t("Проверка завершена", "Check complete"));
    if (key === "bg")
      return run("background", { enabled: !m.background }, saved);
    if (key === "more") {
      limit += 60;
      mount();
      return;
    }
    if (["sale", "buy"].includes(key)) {
      scope = key;
      status = "";
      query = "";
      limit = 60;
      render();
    }
  }
  return { pages, layout, action, mount };
})();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !pending && !dialog.open) run("read");
});
