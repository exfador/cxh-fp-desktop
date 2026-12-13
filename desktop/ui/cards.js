"use strict";
function showChatCard(
  first,
  {
    c,
    s,
    owner,
    seller,
    request,
    avatar,
    participant,
    remember,
    textError,
    valid,
  },
) {
  const orders = [
    ...new Set(
      s.rows
        .filter((r) => r.system && /^[A-Z0-9]{8}$/.test(r.order))
        .map((r) => r.order),
    ),
  ].reverse();
  const allowed = (key) =>
    key === "peer" || key === "self" || orders.includes(key);
  if (!allowed(first) || !valid()) return;
  const title = (key) =>
    orders.includes(key)
      ? t("Заказ #", "Order #") + key
      : t("Профиль", "Profile");
  const history = [],
    cache = new Map();
  let active,
    generation = 0,
    external = "";
  sheet(title(first), `<section id="chat-card" aria-live="polite"></section>`);
  const root = $("#chat-card"),
    heading = $("#modal-title");
  const jump = (key, label, cls = "card-jump") =>
    `<button type="button" class="${cls}" data-jump="${key}">${key === "self" || key === "peer" ? avatar(participant(key === "self", c)) : ""}<span>${esc(label)}</span>${icon("ChevronRight", 15)}</button>`;
  const field = (label, value) =>
    value
      ? `<div class="card-field"><small>${label}</small>${value}</div>`
      : "";
  const externalButton = () =>
    external
      ? `<button type="button" class="line card-out" data-external>${icon("SquareArrowOutUpRight", 17)}${t("Открыть на FunPay", "Open on FunPay")}</button>`
      : "";
  function deal(r) {
    const row = sales.chatSale(seller, r.id);
    const local = m.orders.find(
      (o) => String(o.seller) === String(seller) && o.id === r.id,
    );
    const status = sales.statusOf(r.status);
    const stars = Number(r.rating);
    const buyer = r.buyer || (r.buying ? owner : c.name);
    const vendor = r.vendor || (r.buying ? c.name : owner);
    const category = r.category || row?.category;
    const desc = r.description || row?.description;
    return `<div class="card-hero deal-hero">
      <div class="card-value"><span class="card-status ${status}">${esc(orderLabel(r.status))}</span><strong>${sales.money(r.price, r.currency)}</strong></div>
      ${category ? `<small>${esc(category)}</small>` : ""}${desc ? `<p class="card-product">${esc(desc)}</p>` : ""}
    </div><div class="card-fields">
      ${field(t("Покупатель", "Buyer"), jump(r.buying ? "self" : "peer", buyer))}
      ${field(t("Продавец", "Seller"), jump(r.buying ? "peer" : "self", vendor))}
      ${field(t("Количество", "Quantity"), esc(r.quantity))}
      ${field(t("Дата заказа", "Order date"), row && sales.issued(row))}
      ${field(t("Выдача", "Delivery"), local?.native && esc(orderLabel(local.native)))}
      ${field(t("Оценка", "Rating"), stars >= 1 && stars <= 5 ? `<span class="card-stars">${icon("Star", 16)}${stars} / 5</span>` : "")}
    </div>${sales.parameters(r.parameters)}`;
  }
  function person(r) {
    const photo = r.photo || participant(r.uid === seller, c).photo;
    const status = r.banned
      ? t("Заблокирован", "Banned")
      : r.online
        ? t("Онлайн", "Online")
        : t("Не в сети", "Offline");
    const stat = (value, label) =>
      `<div><strong>${esc(value)}</strong><small>${label}</small></div>`;
    return `<div class="card-hero profile-hero">
       <div class="row"><div class="card-photo">${avatar({ id: r.uid, name: r.name, photo })}</div>
       <div class="grow"><strong>${esc(r.name)}</strong><small class="${r.banned ? "risk" : r.online ? "good" : ""}">${status}</small></div></div>
       <div class="card-stats">${stat(r.uid, "ID")}${stat(r.lots, t("Лотов", "Lots"))}${stat(r.categories, t("Категорий", "Categories"))}</div>
     </div>
     ${
       orders.length
         ? `<section class="card-related"><h3>${t("Заказы в переписке", "Orders in loaded messages")}</h3>
     <div>${orders.map((key) => jump(key, "#" + key, "card-order")).join("")}</div></section>`
         : ""
     }`;
  }
  function display(body, busy = false) {
    const back = history.length
      ? `<button type="button" class="lite card-back" data-return>${icon("ArrowLeft", 16)}${esc(title(history.at(-1)))}</button>`
      : "";
    root.setAttribute("aria-busy", String(busy));
    root.innerHTML = back + body + externalButton();
    dialog.scrollTop = 0;
  }
  async function show(key) {
    const token = ++generation;
    const live = () =>
      root.isConnected && dialog.open && generation === token && valid();
    if (!live() || !allowed(key)) return;
    const order = orders.includes(key),
      self = key === "self";
    active = key;
    external = order ? `https://funpay.com/orders/${key}/` : "";
    heading.textContent = title(key);
    if (root.contains(document.activeElement)) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    try {
      let result = cache.get(key);
      if (!result) {
        display(
          `<div class="card-wait" role="status">${icon("RefreshCw", 18)}${t("Загружаем данные FunPay…", "Loading FunPay details…")}</div>`,
          true,
        );
        const context = { peer: c.id, name: c.name };
        result = order
          ? await request("chatOrder", { ...context, order: key })
          : await request("chatProfile", { ...context, self });
        if (!live()) return;
        if (order) {
          if (result.id !== key || (s.member && result.member !== s.member))
            throw "changed";
          s.member = result.member;
        } else if (
          !Number.isSafeInteger(result.uid) ||
          result.uid <= 0 ||
          (self ? result.uid !== seller : s.member && result.uid !== s.member)
        )
          throw "changed";
        if (!order) remember(self, result.photo);
        cache.set(key, result);
      }
      if (!order) external = `https://funpay.com/users/${result.uid}/`;
      display(order ? deal(result) : person(result));
    } catch (code) {
      if (!live()) return;
      if (code === "changed") external = "";
      const message =
        code === "member"
          ? t(
              "FunPay не передал ID собеседника. Загрузите предыдущие сообщения и попробуйте снова.",
              "No participant ID yet. Load earlier messages and try again.",
            )
          : textError(code);
      display(
        `<div class="card-error"><p role="alert">${esc(message)}</p><button type="button" class="lite" data-repeat>${icon("RefreshCw", 16)}${t("Повторить", "Retry")}</button></div>`,
      );
    }
  }
  root.addEventListener("click", async (event) => {
    const button = event.target.closest("button");
    if (!button || event.detail > 1 || !valid()) return;
    const next = button.dataset.jump;
    if (next && allowed(next)) {
      const previous = history.indexOf(next);
      if (previous < 0) history.push(active);
      else history.length = previous;
      return show(next);
    }
    if (button.hasAttribute("data-return") && history.length)
      return show(history.pop());
    if (button.hasAttribute("data-repeat")) return show(active);
    if (button.hasAttribute("data-external") && external) {
      button.disabled = true;
      try {
        await request("link", { url: external });
      } catch {
        if (button.isConnected)
          $(".err").textContent = t(
            "Не удалось открыть ссылку.",
            "Could not open link.",
          );
      } finally {
        button.disabled = false;
      }
    }
  });
  show(first);
}
