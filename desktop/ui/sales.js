"use strict";
const sales = (() => {
  const index = new Map(),
    limit = 40;
  let shop,
    profile,
    wallet,
    rows = [],
    visible = [],
    period = 0,
    local = false,
    offset = 0,
    filterKey = "",
    busy = false,
    more = false,
    known = false,
    synced = 0,
    checked = 0,
    nextPage = 0,
    redraw = false,
    cacheWarning = false,
    failure = "",
    incomplete = false,
    loadedArchive = false;
  const here = () => !deviceApp && m.configured && (page === "home" || page === "orders");
  const remote = () => page === "orders" && m.configured && !local;
  const locale = () => t("ru-RU", "en-GB");
  const formats = new Map();
  function count(n) {
    if (!formats.has(m.lang))
      formats.set(m.lang, new Intl.NumberFormat(locale()));
    return formats.get(m.lang).format(n);
  }
  let dirty = false,
    renderedRows,
    totalsCache,
    activeCount = 0;
  let frame = 0;
  const slots = { identity, summary, recent };
  const markup = {};
  function slot(id) {
    markup[id] = slots[id]();
    return `<div class="sale-slot" id="slot-${id}">${markup[id]}</div>`;
  }
  const money = (s, unit) => {
    const [whole, cents] = s.split(".");
    const symbol = { RUB: "₽", USD: "$", EUR: "€" }[unit] || unit;
    return esc(
      (whole === "-0" ? "−" : "") +
        count(BigInt(whole)) +
        (cents ? t(",", ".") + cents : "") +
        "\u00a0" +
        symbol,
    );
  };
  const issued = (r) => date(r.ts / 1000);
  const units = ["rub", "usd", "eur"];
  const heading = () => t("Заказы", "Orders");
  const label = (status) =>
    ({
      PAID: t("В работе", "In progress"),
      CLOSED: t("Завершено", "Completed"),
      REFUNDED: t("Возвраты", "Refunded"),
      OTHER: t("Другие", "Other"),
    })[status] || t("Все заказы", "All orders");
  const statusOf = (status) =>
    ["PAID", "CLOSED", "REFUNDED"].includes(status) ? status : "OTHER";
  let buying = false,
    purchaseBusy = false,
    purchaseMore = false,
    purchaseError = "",
    purchaseKnown = false;
  const purchases = new Map();
  const isBuying = () => buying && remote();
  function clearPurchases() {
    purchases.clear();
    purchaseMore = purchaseKnown = false;
    purchaseError = "";
  }
  async function fetchPurchases(continuation = false) {
    if (!isBuying() || purchaseBusy) return;
    purchaseBusy = true;
    purchaseError = "";
    render();
    try {
      if (!shop) shop = await inbox.request("shop");
      const owner = shop.seller;
      const result = await inbox.request("purchases", {
        seller: owner,
        more: continuation,
      });
      if (result.seller !== shop?.seller || owner !== result.seller)
        throw "changed";
      if (!continuation) purchases.clear();
      for (const r of result.rows) {
        r.buyer = r.vendor || t("Продавец", "Seller");
        r.buyerId = r.vendorId;
        prepare(r);
        purchases.set(r.id, r);
      }
      purchaseMore = result.more;
      purchaseKnown = true;
    } catch (reason) {
      if (["changed", "authorization", "config"].includes(reason))
        clearPurchases();
      purchaseError = reason || "unavailable";
    } finally {
      purchaseBusy = false;
      if (isBuying()) render();
    }
  }
  function purchaseNote() {
    const title = purchaseBusy
      ? t("Загружаем покупки…", "Loading purchases…")
      : purchaseError
        ? t("Не удалось загрузить покупки.", "Could not load purchases.")
        : t("Загружено покупок", "Purchases loaded") +
          " · " +
          count(purchases.size);
    return `<div class="sale-caption"><small class="${purchaseError ? "warn" : ""}" role="status">${title}</small>
      <div class="actions">${purchaseError ? btn("purchases-retry", "RefreshCw", t("Повторить", "Retry"), "lite") : ""}
      ${btn("market:purchases", "SquareArrowOutUpRight", t("На FunPay", "On FunPay"), "lite")}</div></div>`;
  }
  function parameters(data) {
    if (!data) return "";
    const entries = [
      [t("Ник персонажа", "Character name"), data.player],
      [t("Сервер", "Server"), data.server],
      [t("Сторона", "Faction"), data.side],
      ...(data.fields || []),
    ].filter(([, v]) => v);
    if (!entries.length) return "";
    return `<section class="item-params"><h3>${t("Параметры заказа", "Order details")}</h3>
      <dl>${entries.map(([key, val]) => `<div><dt>${esc(key)}</dt><dd>${esc(val)}</dd></div>`).join("")}</dl></section>`;
  }
  async function loadParameters(order, buyer) {
    const node = $("#order-parameters");
    if (!node || !shop) return;
    try {
      const data = await inbox.request("orderInfo", {
        order,
        seller: shop.seller,
        buying: buyer,
      });
      if (!node.isConnected) return;
      node.innerHTML = `<div class="between"><small>${t("Количество", "Quantity")}</small><strong>${esc(data.quantity)}</strong></div>
        ${data.rating ? `<div class="between"><small>${t("Оценка", "Rating")}</small><span>${esc(data.rating)} / 5</span></div>` : ""}
        ${parameters(data)}`;
      const status = $("#order-status");
      status.textContent = orderLabel(data.status);
      status.className = statusOf(data.status);
    } catch {
      if (node.isConnected)
        node.innerHTML = `<div class="between"><small>${t("Параметры недоступны", "Details unavailable")}</small>
        ${btn("details-retry:" + order, "RefreshCw", t("Повторить", "Retry"), "lite")}</div>`;
    }
  }
  async function market(key) {
    if (key !== "purchases" && !/^[A-Z0-9]{6,12}$/.test(key)) return;
    try {
      await inbox.request("link", {
        url:
          "https://funpay.com/orders/" + (key === "purchases" ? "" : key + "/"),
      });
    } catch {
      toast(t("Не удалось открыть FunPay", "Could not open FunPay"), "error");
    }
  }
  function prepare(r) {
    r.ts = Date.parse(r.created + "+03:00");
    r.group = statusOf(r.status);
    r.cents = BigInt(r.price.replace(".", ""));
    r.find = [
      r.id,
      "#" + r.id,
      r.status,
      r.description,
      r.buyer,
      r.category,
      r.price,
      r.currency,
    ]
      .join(" ")
      .toLocaleLowerCase();
  }
  function reset() {
    clearPurchases();
    shop = profile = wallet = null;
    index.clear();
    dirty = false;
    activeCount = 0;
    totalsCache = renderedRows = null;
    rows = visible = [];
    synced = offset = period = 0;
    known = more = loadedArchive = cacheWarning = incomplete = false;
    filterKey = "";
  }
  function collect(batch) {
    for (const r of batch) {
      const old = index.get(r.id);
      if (
        old &&
        [
          "created",
          "description",
          "category",
          "price",
          "currency",
          "buyer",
          "photo",
          "buyerId",
          "status",
        ].every((key) => old[key] === r[key])
      )
        continue;
      dirty = true;
      activeCount +=
        Number(r.status === "PAID") - Number(old?.status === "PAID");
      prepare(r);
      index.set(r.id, r);
    }
  }
  function sort() {
    if (!dirty) return;
    dirty = false;
    rows = Array.from(index.values()).sort((a, b) => b.ts - a.ts);
  }
  function display() {
    if (frame || !here()) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!here()) return;
      if (interacting()) {
        redraw = true;
        return;
      }
      redraw = false;
      if (page === "home") {
        for (const [id, create] of Object.entries(slots)) {
          const el = $("#slot-" + id);
          if (!el) continue;
          const html = create();
          if (markup[id] === html) continue;
          const key = el.contains(document.activeElement)
            ? document.activeElement.dataset.act
            : null;
          el.innerHTML = markup[id] = html;
          if (key)
            el.querySelector(`[data-act="${CSS.escape(key)}"]`)?.focus({
              preventScroll: true,
            });
        }
      } else if (remote() && !isBuying()) {
        if (renderedRows !== rows || !visible.length) return render();
        const status = $(".sale-caption .sync-note");
        if (status) status.outerHTML = note();
        const rescan = $('[data-act="rescan"]');
        if (rescan) rescan.disabled = busy || more;
      }
    });
  }
  async function fetchPage(continuation, full = false) {
    const part = await inbox.request("sales", {
      seller: shop.seller,
      more: continuation,
      full,
    });
    if (part.seller !== shop.seller) throw "changed";
    if (!continuation && !part.rows.length && shop.active > 0)
      throw "incomplete";
    collect(part.rows);
    sort();
    known = true;
    more = incomplete = part.more;
    synced = part.synced * 1000;
    cacheWarning = !part.persisted;
    nextPage = Date.now() + 5000;
  }
  function fail(reason) {
    if (["authorization", "changed", "config"].includes(reason)) reset();
    failure = reason || "unavailable";
    more = false;
  }
  async function refresh(full = false) {
    if (isBuying()) return fetchPurchases();
    if (!here() || busy) return;
    busy = true;
    failure = "";
    more = false;
    checked = Date.now();
    display();
    try {
      const data = await inbox.request("shop");
      if (data.seller !== shop?.seller) reset();
      shop = data;
      display();
      const seller = shop.seller;
      if (!loadedArchive) {
        let start = 0;
        do {
          const part = await inbox.request("archive", { seller, start });
          collect(part.rows);
          synced = part.synced * 1000;
          incomplete = !part.complete;
          start = part.next;
        } while (start);
        loadedArchive = true;
        known = !!synced;
        sort();
        display();
      }
      try {
        await fetchPage(false, full);
      } catch (e) {
        if (["authorization", "changed"].includes(e)) throw e;
        fail(e);
      }
      display();
      for (const field of ["balance", "profile"]) {
        try {
          const value = await inbox.request(field, { seller });
          if (field === "balance") wallet = value;
          else profile = value;
        } catch (e) {
          if (["authorization", "changed"].includes(e)) throw e;
          if (field === "balance") wallet = null;
          else profile = null;
          if (!failure) failure = "details";
        }
        display();
      }
    } catch (e) {
      fail(e);
    } finally {
      busy = false;
      checked = Date.now();
      display();
    }
  }
  async function tick() {
    if (!here() || busy || document.hidden || isBuying()) return;
    if (redraw && !dialog.open && !choices.active()) display();
    if (
      Date.now() - checked >= 180000 &&
      !pending &&
      !dialog.open &&
      !choices.active()
    )
      return refresh();
    if (more && Date.now() >= nextPage) {
      busy = true;
      try {
        await fetchPage(true);
      } catch (e) {
        fail(e);
      } finally {
        busy = false;
        display();
      }
    }
  }
  setInterval(tick, 700);
  function mount() {
    if (!m.configured) {
      reset();
      checked = 0;
      return;
    }
    if (isBuying()) {
      if (!purchaseKnown && !purchaseBusy && !purchaseError)
        queueMicrotask(() => fetchPurchases());
      return;
    }
    if (here() && !checked && !busy) queueMicrotask(tick);
  }
  function periodRows() {
    const source = isBuying() ? Array.from(purchases.values()) : rows;
    if (!period) return source;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - period + 1);
    return source.filter((r) => r.ts >= start.getTime());
  }
  function selector() {
    return `<div class="range" role="group" aria-label="${t("Период", "Period")}">${[
      [1, t("Сегодня", "Today")],
      [7, t("7 дней", "7 days")],
      [30, t("30 дней", "30 days")],
      [0, t("Всё время", "All time")],
    ]
      .map(([n, title]) =>
        btn("period:" + n, "", title, "", `aria-pressed="${period === n}"`),
      )
      .join("")}</div>`;
  }
  function note() {
    const items = [];
    if (failure) {
      const reason =
        failure === "authorization"
          ? t("FunPay не подтвердил вход.", "FunPay did not confirm sign-in.")
          : failure === "details"
            ? t(
                "Часть данных профиля недоступна.",
                "Some profile data is unavailable.",
              )
            : t("Не удалось обновить заказы.", "Could not update orders.");
      items.push(
        `<span class="warn">${reason}</span> ${btn("refresh", "RefreshCw", t("Повторить", "Retry"), "lite")}`,
      );
    }
    if (
      !busy &&
      !failure &&
      known &&
      !incomplete &&
      shop &&
      activeCount !== shop.active
    )
      items.push(
        `<span class="warn">${t("Число активных продаж изменилось. Обновите заказы.", "Active sales have changed. Refresh your orders.")}</span>`,
      );
    if (cacheWarning)
      items.push(
        t(
          "История не сохранена на компьютере.",
          "History could not be saved to this PC.",
        ),
      );
    if (more || (incomplete && known))
      items.push(
        t("Загружено заказов", "Orders loaded") +
          " · " +
          count(rows.length) +
          " · " +
          t("Итог пока неполный", "Partial totals"),
      );
    else if (busy || (!known && !failure))
      items.push(t("Обновляем данные FunPay…", "Updating FunPay data…"));
    else if (known && synced)
      items.push(
        t("Данные FunPay", "FunPay data") + " · " + date(synced / 1000),
      );
    return `<small class="sync-note" role="status">${items.join(" · ")}</small>`;
  }
  function identity() {
    if (!shop)
      return `<h2>${t("Магазин FunPay", "FunPay shop")}</h2><p>${failure ? t("Профиль недоступен", "Profile unavailable") : t("Загружаем профиль…", "Loading profile…")}</p>`;
    const photo = inbox.portraitURL(profile?.photo);
    const info = ["ID " + shop.seller];
    if (profile)
      info.push(
        t("Лотов", "Listings") + " " + count(profile.lots),
        t("Категорий", "Categories") + " " + count(profile.categories),
      );
    return `<div class="seller">
      <span class="seller-face" aria-hidden="true">${esc(Array.from(shop.name)[0]?.toUpperCase())}${photo ? `<img referrerpolicy="no-referrer" src="${esc(photo)}" alt="">` : ""}</span>
      <div><h2>${esc(shop.name)}</h2><div class="seller-info">FunPay · ${info.join(" · ")}</div></div></div>
      <button class="funds" data-act="funds" ${!wallet && busy ? "disabled" : ""}><span>${t("Баланс", "Balance")}</span>
      ${wallet ? units.map((k) => `<strong>${money(wallet[k].total, k.toUpperCase())}</strong>`).join("") : `<strong>${busy ? "…" : "—"}</strong>`}${icon("ChevronRight", 16)}</button>`;
  }
  document.addEventListener(
    "error",
    (e) => {
      if (e.target.matches?.(".seller-face img")) e.target.remove();
    },
    true,
  );
  function funds() {
    if (!shop) return;
    const table = wallet
      ? `<table class="balances"><thead><tr><th>${t("Валюта", "Currency")}</th><th>${t("Всего", "Total")}</th><th>${t("Доступно", "Available")}</th></tr></thead><tbody>${units.map((k) => `<tr><th>${k.toUpperCase()}</th><td>${money(wallet[k].total, k.toUpperCase())}</td><td>${money(wallet[k].available, k.toUpperCase())}</td></tr>`).join("")}</tbody></table>`
      : `<p>${busy ? t("Загружаем баланс…", "Loading balance…") : t("Баланс недоступен. Обновите данные обзора.", "Balance unavailable. Refresh the overview.")}</p>`;
    sheet(
      t("Баланс FunPay", "FunPay balance"),
      `<p>${esc(shop.name)} · ID ${shop.seller}</p>${table}<p>${t("Активных продаж на FunPay", "Active FunPay sales")} · ${count(shop.active)}</p>`,
    );
  }
  function totals() {
    const key = [period, m.lang, new Date().toDateString()].join("/");
    if (totalsCache?.rows === rows && totalsCache.key === key)
      return totalsCache;
    const list = periodRows();
    const counts = {
      "": list.length,
      PAID: 0,
      CLOSED: 0,
      REFUNDED: 0,
      OTHER: 0,
    };
    const totals = new Map();
    for (const r of list) {
      counts[r.group]++;
      if (r.group === "CLOSED")
        totals.set(r.currency, (totals.get(r.currency) || 0n) + r.cents);
    }
    const sums = Array.from(totals, ([unit, total]) => {
      const digits = (total < 0n ? -total : total).toString().padStart(3, "0");
      return money(
        (total < 0n ? "-" : "") + digits.slice(0, -2) + "." + digits.slice(-2),
        unit,
      );
    }).join(" · ");
    if (!counts.OTHER) delete counts.OTHER;
    totalsCache = { rows, key, counts, sums };
    return totalsCache;
  }
  function summary() {
    const { counts, sums } = totals();
    const parts = Object.entries(counts);
    const stat = ([code, n]) =>
      `<button data-act="sales:${code}" class="metric ${code}" ${!known || (!n && code) ? "disabled" : ""}><span>${label(code)}</span><b>${known ? count(n) : "—"}</b></button>`;
    const segments = parts
      .slice(1)
      .filter(([, n]) => n)
      .map(([code, n]) => `<i class="${code}" style="flex:${n}"></i>`)
      .join("");
    return `<section class="panel sales-summary">
      <div class="between"><h2>${heading()}</h2>${selector()}</div>
      <div class="metrics">${parts.map(stat).join("")}</div>
      <div class="ratios" aria-hidden="true">${segments}</div>
      <div class="sale-caption">${note()}${sums ? `<small class="confirmed-total">${t("Сумма завершённых", "Completed order value")} · <strong>${sums}</strong></small>` : ""}${shop ? `<small>${t("Активных на FunPay", "Active on FunPay")} · <strong>${count(shop.active)}</strong></small>` : ""}</div>
    </section>`;
  }
  function buyerAvatar(r) {
    return inbox.avatar({ id: r.buyerId, name: r.buyer, photo: r.photo }, true);
  }
  function row(r, compact = false) {
    return `<button type="button" class="entry sale" data-act="sale:${esc(encodeURIComponent(r.id))}">
      ${buyerAvatar(r)}<span class="grow"><strong>#${esc(r.id)} <span class="buyer">${esc(r.buyer)}</span></strong>
      ${compact ? "" : `<small class="sale-description">${esc(r.description)}</small>`}<small>${issued(r)}</small></span>
      <span class="right"><strong>${money(r.price, r.currency)}</strong><small class="${r.group}">${esc(orderLabel(r.status))}</small></span>
      ${icon("ChevronRight", 16)}</button>`;
  }
  function blank() {
    if (!known)
      return empty(
        "Receipt",
        failure
          ? t("Заказы недоступны", "Orders unavailable")
          : t("Загружаем заказы…", "Loading orders…"),
        failure
          ? t(
              "Откройте историю бота или повторите загрузку.",
              "View local history or retry.",
            )
          : "",
      );
    return empty(
      "Receipt",
      period
        ? t("Нет заказов за этот период", "No orders in this period")
        : t("Продаж пока нет", "No sales yet"),
      t("Здесь появятся заказы из FunPay.", "FunPay orders will appear here."),
    );
  }
  function recent() {
    return rows.length
      ? `<div class="entries">${rows
          .slice(0, 3)
          .map((r) => row(r, true))
          .join("")}</div>`
      : blank();
  }
  function tabs() {
    if (!m.configured) return "";
    return `<div class="between order-switch"><div class="range">${btn("origin:funpay", "Receipt", t("Продажи", "Sales"), "", `aria-pressed="${!local && !buying}"`)}${btn("origin:purchases", "ShoppingBag", t("Мои покупки", "My purchases"), "", `aria-pressed="${buying}"`)}${btn("origin:local", "History", t("История бота", "Bot history"), "", `aria-pressed="${local}"`)}</div>${local ? "" : selector()}</div>`;
  }
  function orders() {
    renderedRows = rows;
    const source = periodRows();
    visible = ordering.sorted("sales", source);
    return (
      tabs() +
      (isBuying()
        ? purchaseNote()
        : `<div class="sale-caption">${note()}${btn("rescan", "History", t("Сверить всю историю", "Recheck all orders"), "lite", busy || more ? "disabled" : "")}</div>`) +
      (visible.length
        ? listTools(
            visible,
            source.map((r) => r.group),
          ) +
          `<section class="panel"><div class="entries" id="results"></div>
        <div id="nomatch" class="empty" hidden><h3>${t("Совпадений нет", "No matches")}</h3>${btn("reset-filter", "RefreshCw", t("Сбросить фильтры", "Reset filters"), "lite")}</div>
        <div class="pager"></div></section>`
        : `<section class="panel">${isBuying() ? empty("ShoppingBag", purchaseError ? t("Покупки недоступны", "Purchases unavailable") : purchaseBusy ? t("Загружаем покупки…", "Loading purchases…") : period ? t("Нет покупок за этот период", "No purchases for this period") : t("Покупок пока нет", "No purchases yet"), "") : blank()}</section>`) +
      (isBuying() && purchaseMore
        ? btn(
            "purchases-more",
            "ChevronDown",
            t("Загрузить ещё", "Load more"),
            "line",
            purchaseBusy ? "disabled" : "",
          )
        : "")
    );
  }
  function filterRows() {
    const query = $("#query").value.toLocaleLowerCase().trim(),
      group = $("#filter")?.value || "";
    const key = [query, group, period, ordering.mode("sales")].join("|");
    if (key !== filterKey) {
      offset = 0;
      filterKey = key;
    }
    const labels = new Map();
    const matches = (r) => {
      if (group && group !== r.group) return false;
      if (!query || r.find.includes(query)) return true;
      if (!labels.has(r.status))
        labels.set(
          r.status,
          orderLabel(r.status).toLocaleLowerCase().includes(query),
        );
      return labels.get(r.status);
    };
    const result = group || query ? visible.filter(matches) : visible;
    if (offset >= result.length) offset = 0;
    $("#results").innerHTML = result
      .slice(offset, offset + limit)
      .map((r) => row(r))
      .join("");
    $("#nomatch").hidden = !!result.length;
    $(".list-tools [data-act='clear-search']").hidden = !$("#query").value;
    $("#matches").textContent =
      query || group
        ? count(result.length) + " / " + count(visible.length)
        : count(result.length);
    $(".pager").hidden = result.length <= limit;
    $(".pager").innerHTML =
      btn(
        "turn:prev",
        "ChevronLeft",
        t("Назад", "Previous"),
        "line",
        offset ? "" : "disabled",
      ) +
      `<small>${count(offset + 1)}–${count(Math.min(offset + limit, result.length))} / ${count(result.length)}</small>` +
      btn(
        "turn:next",
        "ChevronRight",
        t("Далее", "Next"),
        "line",
        offset + limit < result.length ? "" : "disabled",
      );
  }
  function details(id) {
    const r = (isBuying() ? purchases : index).get(decodeURIComponent(id));
    if (!r) return;
    const history =
      !isBuying() &&
      m.orders.find(
        (o) => String(o.seller) === String(shop.seller) && o.id === r.id,
      );
    sheet(
      "#" + r.id,
      `<div class="between"><strong id="order-status" class="${r.group}">${esc(orderLabel(r.status))}</strong><strong>${money(r.price, r.currency)}</strong></div>
        <div><small>${esc(r.category)}</small><p class="sale-text">${esc(r.description)}</p></div>
        <div class="between"><small>${isBuying() ? t("Продавец", "Seller") : t("Покупатель", "Buyer")}</small><span class="buyer-identity">${buyerAvatar(r)}<strong>${esc(r.buyer)}</strong></span></div>
        <div class="between"><small>${t("Дата заказа", "Order date")}</small><span>${issued(r)}</span></div>
        <div id="order-parameters" class="stack" role="status"><small>${t("Загружаем параметры…", "Loading order details…")}</small></div>
        ${btn("market:" + esc(r.id), "SquareArrowOutUpRight", t("Открыть на FunPay", "Open on FunPay"), "line")}
        ${history?.native ? `<p>${t("Выдача", "Delivery")} · ${esc(orderLabel(history.native))}</p>` : ""}`,
    );
    $("#commit").focus({ preventScroll: true });
    loadParameters(r.id, isBuying());
  }
  function action(a, i) {
    if (a === "market") {
      market(i);
      return true;
    }
    if (a === "details-retry") {
      loadParameters(i, isBuying());
      return true;
    }
    if (a === "purchases-more" || a === "purchases-retry") {
      fetchPurchases(a === "purchases-more");
      return true;
    }
    if (a === "funds") {
      funds();
      return true;
    }
    if (a === "sale") {
      details(i);
      return true;
    }
    if (a === "rescan") {
      refresh(true);
      return true;
    }
    if (a === "turn") {
      offset = Math.max(0, offset + (i === "prev" ? -limit : limit));
      filterRows();
      motion.enter($("#results"), 0, 6);
      window.scrollTo(0, 0);
      $("#query").focus({ preventScroll: true });
      return true;
    }
    if (!["origin", "sales", "period"].includes(a)) return false;
    if (
      (a === "period" && +i === period) ||
      (a === "origin" &&
        i === (local ? "local" : buying ? "purchases" : "funpay"))
    )
      return true;
    offset = 0;
    if (a === "period") period = Number(i);
    else {
      local = a === "origin" && i === "local";
      buying = a === "origin" && i === "purchases";
      if (buying) {
        purchaseKnown = false;
        purchaseError = "";
      }
      if (a === "origin") period = 0;
      page = "orders";
      stage.replaceChildren();
    }
    render();
    if (a === "period") {
      motion.enter($(".metrics") || $("#results"));
      motion.playRatios();
    } else if (a === "origin") motion.enter($("#results"));
    if (a === "sales" && i && $("#filter")) {
      $("#filter").value = i;
      choices.sync($("#filter"));
      filterRows();
    }
    if (a !== "period") window.scrollTo(0, 0);
    return true;
  }
  async function fromBanner(target) {
    if (!here() || page !== "orders" || dialog.open) return;
    if (local || period || buying) {
      go();
      render();
    }
    if (!busy) await refresh();
    if (!remote() || dialog.open || shop?.seller !== target.seller) return;
    if (index.has(target.order)) return details(target.order);
    const input = $("#query");
    if (input) {
      input.value = target.order;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  function go() {
    buying = false;
    local = false;
    offset = period = 0;
  }
  return {
    mount,
    refresh,
    here,
    remote,
    slot,
    orders,
    parameters,
    isBuying,
    tabs,
    filterRows,
    money,
    issued,
    statusOf,
    ownerPhoto: (account) => (shop?.seller === account ? profile?.photo : ""),
    chatSale: (account, key) =>
      shop?.seller === account ? index.get(key) : undefined,
    action,
    fromBanner,
    go,
  };
})();
