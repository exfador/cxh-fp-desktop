const catalog = (() => {
  let rows = [],
    pendingLoad = false,
    errorCode = "",
    loaded = 0;
  let filter = "",
    group = "",
    sort = "name",
    limit = 40;
  const caption = () => t("Лоты на FunPay", "FunPay listings");
  function layout() {
    if (!m.configured)
      return empty(
        "Tag",
        t("Подключите магазин", "Connect your shop"),
        "",
        btn("setup", "Plus", t("Настроить", "Set up")),
      );
    if (!rows.length)
      return empty(
        "Tag",
        errorCode
          ? t("Не удалось загрузить лоты", "Could not load listings")
          : loaded && !pendingLoad
            ? t("Нет активных лотов", "No active listings")
            : t("Загружаем лоты…", "Loading listings…"),
        "",
        errorCode ? btn("refresh", "RefreshCw", t("Повторить", "Retry")) : "",
      );
    const groups = [
      ...new Set(rows.map((r) => r.category).filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b, m.lang));
    if (!groups.includes(group)) group = "";
    const options = (pairs, v) =>
      pairs
        .map(
          ([value, label]) =>
            `<option value="${esc(value)}" ${v === value ? "selected" : ""}>${esc(label)}</option>`,
        )
        .join("");
    return `<div class="between lot-caption"><div><h2>${caption()}</h2><small id="lots-count" role="status"></small></div>
      <small>${pendingLoad ? t("Обновляем…", "Refreshing…") : errorCode ? t("Не удалось обновить", "Could not refresh") : t("С автовыдачей", "Automatic delivery") + " · " + rows.filter((r) => r.auto).length}</small></div>
      <div class="lot-controls">
      <input type="search" id="lots-search" placeholder="${t("Найти лот или сервер", "Find listing or server")}" aria-label="${t("Поиск по лотам", "Search listings")}" value="${esc(filter)}">
      <select id="lots-cat" aria-label="${t("Категория", "Category")}">${options([["", t("Все категории", "All categories")], ...groups.map((g) => [g, g])], group)}</select>
      <select id="lots-order" aria-label="${t("Сортировка", "Sort by")}">${options(
        [
          ["name", t("По названию", "By name")],
          ["min", t("Сначала дешевле", "Lowest price")],
          ["max", t("Сначала дороже", "Highest price")],
          ["stock", t("Мало на складе", "Low stock")],
        ],
        sort,
      )}</select>
      </div>
      <section class="panel"><div class="entries" id="lots-table"></div></section>`;
  }
  function draw() {
    const table = $("#lots-table");
    if (!table) return;
    const search = filter.toLocaleLowerCase().trim();
    const matches = rows.filter(
      (r) => (!group || r.category === group) && r.find.includes(search),
    );
    const collator = new Intl.Collator(m.lang, { numeric: true });
    matches.sort((a, b) => {
      if (sort === "stock")
        return (a.stock ?? Infinity) - (b.stock ?? Infinity);
      if (sort === "name") return collator.compare(a.name, b.name);
      return (
        a.currency.localeCompare(b.currency) ||
        (sort === "max" ? -1 : 1) * (Number(a.price) - Number(b.price))
      );
    });
    $("#lots-count").textContent =
      t("Найдено ", "Matches ") + matches.length + " / " + rows.length;
    table.innerHTML =
      matches
        .slice(0, limit)
        .map(
          (
            r,
          ) => `<button type="button" class="entry sale" data-act="listing:${r.id}">
      ${badge(r.auto ? "Zap" : "Tag")}<span class="grow"><strong>${esc(r.name)}</strong>
      <small>${esc([r.category, r.server].filter(Boolean).join(" · "))}</small></span>
      <span class="right"><strong>${sales.money(r.price, r.currency)}</strong><small>${r.stock == null ? "" : t("Остаток ", "Stock ") + esc(r.stock)}</small></span>${icon("SquareArrowOutUpRight", 16)}</button>`,
        )
        .join("") +
      (!matches.length
        ? empty(
            "Search",
            t("Совпадений нет", "No results"),
            "",
            btn(
              "listing:reset",
              "RefreshCw",
              t("Сбросить фильтры", "Reset filters"),
            ),
          )
        : matches.length > limit
          ? btn(
              "listing:more",
              "ChevronDown",
              t("Показать ещё", "Show more"),
              "lite",
            )
          : "");
  }
  async function refresh() {
    if (pendingLoad || !m.configured || page !== "catalog") return;
    pendingLoad = true;
    errorCode = "";
    try {
      const data = await inbox.request("catalog");
      rows = data.rows.map((r) => ({
        ...r,
        find: [r.id, r.name, r.category, r.server]
          .join(" ")
          .toLocaleLowerCase(),
      }));
    } catch (e) {
      if (["authorization", "changed", "config"].includes(e)) rows = [];
      errorCode = e;
    } finally {
      loaded = Date.now();
      pendingLoad = false;
      if (page === "catalog") render();
    }
  }
  function mount() {
    if (page !== "catalog") return;
    const listen = () => {
      filter = $("#lots-search").value;
      group = $("#lots-cat").value;
      sort = $("#lots-order").value;
      limit = 40;
      draw();
    };
    $("#lots-search")?.addEventListener("input", listen);
    $("#lots-cat")?.addEventListener("change", listen);
    $("#lots-order")?.addEventListener("change", listen);
    draw();
    if (Date.now() - loaded > 180000) queueMicrotask(refresh);
  }
  async function action(id) {
    if (id === "more") {
      limit += 40;
      draw();
      return;
    }
    if (id === "reset") {
      filter = group = "";
      limit = 40;
      render();
      return;
    }
    const r = rows.find((row) => row.id === id);
    if (!r) return;
    const type = r.currencyLot ? "chips" : "lots";
    try {
      await inbox.request("link", {
        url: `https://funpay.com/${type}/offer?id=${encodeURIComponent(r.id)}`,
      });
    } catch {
      toast(t("Не удалось открыть лот", "Could not open listing"), "error");
    }
  }
  return { layout, mount, action, refresh };
})();

const templates = (() => {
  const titles = () => ({
    Greetings: t("Приветствие", "Greeting"),
    OrderConfirm: t("После подтверждения", "After confirmation"),
    ReviewReply: t("Ответы на отзывы", "Review replies"),
  });
  function layout() {
    if (!m.configured) return "";
    return `<section class="panel"><div class="panelhead"><h2>${t("Сообщения бота", "Bot messages")}</h2></div>
    <div class="entries">${Object.entries(titles())
      .map(
        (
          [section, title],
          i,
        ) => `<button type="button" class="entry" data-act="template:${section}">${icon(["MessageSquareText", "CircleCheck", "Star"][i])}
    <span class="grow"><strong>${title}</strong><small>${[t("Текст, частота и новые чаты", "Text, frequency and new chats"), t("Сообщение покупателю после завершения заказа", "Message to the buyer after completing an order"), t("Отдельный ответ для каждой оценки", "A separate reply for each rating")][i]}</small></span>${icon("ChevronRight", 16)}</button>`,
      )
      .join("")}</div></section>`;
  }
  function edit(section) {
    const f = m.templates;
    const flag = (key, label) =>
      `<label class="row route-check"><input type="checkbox" data-field="${key}" ${f[key] === "1" ? "checked" : ""}>${label}</label>`;
    const box = (key, label) =>
      `<label>${label}<textarea maxlength="3000" rows="4" data-field="${key}" id="template-text">${esc(f[key] || "")}</textarea></label>`;
    const label = t("Текст сообщения", "Message");
    const save = t("Сохранить", "Save");
    const stars = (n) =>
      flag(
        "star" + n + "Reply",
        t("Отвечать на эту оценку", "Reply to this rating"),
      ) + box("star" + n + "ReplyText", label);
    let body;
    if (section === "Greetings") {
      body =
        box("greetingsText", label) +
        `<label>${t("Интервал между приветствиями, дней", "Greeting interval in days")}<input type="text" inputmode="decimal" data-field="greetingsCooldown" value="${esc(f.greetingsCooldown)}"></label>` +
        flag("onlyNewChats", t("Только в новых чатах", "New chats only")) +
        flag(
          "ignoreSystemMessages",
          t("Не реагировать на системные сообщения", "Ignore system messages"),
        );
    } else if (section === "OrderConfirm") {
      body =
        flag(
          "sendReply",
          t(
            "Отвечать после подтверждения заказа",
            "Reply after order confirmation",
          ),
        ) + box("replyText", label);
    } else if (section === "ReviewReply") {
      body = `<label>${t("Оценка", "Rating")}<select id="template-rating">${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n} / 5</option>`).join("")}</select></label>
      <div id="review-form" class="stack">${stars(5)}</div>`;
    } else return;
    const drafts = {};
    function collect() {
      for (const field of dialog.querySelectorAll("[data-field]")) {
        const key = field.dataset.field;
        let v =
          field.type === "checkbox"
            ? field.checked
              ? "1"
              : "0"
            : field.value.trim();
        if (key === "greetingsCooldown") v = v.replace(",", ".");
        drafts[key] = v;
      }
    }
    sheet(titles()[section], body, save, () => {
      collect();
      const values = {};
      for (const [key, value] of Object.entries(drafts)) {
        if (
          key === "greetingsCooldown" &&
          !/^[0-9]{1,5}(\.[0-9]{1,6})?$/.test(value)
        ) {
          $(".err").textContent = t(
            "Укажите интервал в днях, например 0,5.",
            "Enter an interval in days, e.g. 0.5.",
          );
          return;
        }
        if (
          key.endsWith("Text") &&
          !value &&
          (!key.startsWith("star") ||
            drafts[key.slice(0, -4)] === "1" ||
            f[key])
        ) {
          $(".err").textContent = t(
            "Заполните текст сообщения.",
            "Enter a message.",
          );
          return;
        }
        if (value !== f[key] && value !== "") values[key] = value;
      }
      if (!Object.keys(values).length) return dialog.close();
      run("template", { section, values }, saved);
    });
    $("#template-rating")?.addEventListener("change", (e) => {
      collect();
      $("#review-form").innerHTML = stars(e.target.value);
      for (const field of $("#review-form").querySelectorAll("[data-field]")) {
        const v = drafts[field.dataset.field];
        if (v === undefined) continue;
        if (field.type === "checkbox") field.checked = v === "1";
        else field.value = v;
      }
      $(".err").textContent = "";
    });
    $("#template-text")?.focus({ preventScroll: true });
  }
  return { layout, edit };
})();
