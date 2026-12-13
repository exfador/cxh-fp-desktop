const connections = (() => {
  let issues = [];
  const labels = () => ({
    funpay: t(
      "FunPay не подтвердил вход. Проверьте авторизацию магазина.",
      "FunPay sign-in failed. Check your shop account.",
    ),
    telegram: t(
      "Telegram отклонил токен. Проверьте настройки бота.",
      "Telegram rejected the token. Check bot settings.",
    ),
    shopProxy: t(
      "Прокси FunPay не отвечает. Проверьте адрес и порт.",
      "FunPay proxy is not responding. Check the address and port.",
    ),
    tgProxy: t(
      "Прокси Telegram не отвечает. Проверьте адрес и порт.",
      "Telegram proxy is not responding. Check the address and port.",
    ),
    shopNetwork: t(
      "Нет связи с FunPay. Проверьте сеть и прокси.",
      "FunPay cannot be reached. Check the network and proxy.",
    ),
    tgNetwork: t(
      "Нет связи с Telegram. Проверьте сеть и прокси.",
      "Telegram cannot be reached. Check the network and proxy.",
    ),
    launch: t(
      "Бот не запустился. Подробности в журнале.",
      "The bot could not start. Check the logs.",
    ),
  });
  const switcher = (key, title, on) =>
    `<button type="button" class="notice-switch" data-act="connection:${key}" role="switch" aria-label="${esc(title)}" aria-checked="${on}">${toggle(on)}</button>`;
  function startupLine(key, glyph, label, detail) {
    return `<div class="row start-option">${icon(glyph, 21)}<div class="grow"><strong>${label}</strong><small>${detail}</small></div>${switcher(key, label, !!m[key])}</div>`;
  }
  function service(id) {
    const n = m.network,
      active = n[id + "Active"];
    const name = id === "shop" ? "FunPay" : "Telegram";
    return `<article class="connection-service" data-service="${id}">
      <div class="row"><span class="ic">${icon(id === "shop" ? "ShoppingBag" : "Send", 21)}</span>
      <div class="grow"><h3>${name}</h3><small>${active ? esc(n[id] || t("Проверьте адрес", "Check address")) : t("Прямое подключение", "Direct connection")}</small></div></div>
      <div class="actions">
      ${btn("connection:" + id, "Settings2", active ? t("Сменить", "Change") : t("Добавить прокси", "Add proxy"))}
      ${active ? btn("connection:test-" + id, "Activity", t("Проверить", "Test"), "lite") : ""}
      </div>
      <small role="status" hidden></small></article>`;
  }
  function layout() {
    return (
      `<section class="panel pad stack network-panel"><h2>${t("Автозапуск", "Startup")}</h2>
      ${startupLine("login", "House", t("При входе в Windows", "At Windows sign-in"), t("Открывать панель в трее без показа окна.", "Start the panel in the system tray."))}
      ${startupLine("startBot", "Play", t("Запускать бота вместе с панелью", "Start the bot with the panel"), t("Если магазин настроен и бот ещё не работает.", "Only when the shop is set up and the bot is stopped."))}
      </section>` +
      (m.configured
        ? `<section class="panel pad stack network-panel" id="network-panel">
      <div><h2>${t("Подключения и прокси", "Connections and proxies")}</h2>
      <small>${t("Для FunPay и Telegram можно выбрать разные серверы.", "You can use a separate proxy for each service.")}</small></div>
      <div class="network-grid">${service("shop")}${service("telegram")}</div>
      </section>`
        : "")
    );
  }
  function paint() {
    const header = $(".wrap > .header");
    if (!header || page === "messages") return;
    const was = $(".connection-warning");
    was?.remove();
    if (!issues.length && !m.coreWarning) return;
    const texts = labels();
    const warning = m.coreWarning
      ? `<p>${t("Не удалось обновить компоненты панели в Core. Локальные правки сохранены. Для обновления используйте полную сборку в отдельной папке.", "Could not upgrade panel components in Core. Local edits were preserved. Extract the full package to a new folder.")}</p>`
      : "";
    header.insertAdjacentHTML(
      "afterend",
      `<section class="connection-warning row" role="alert">
      ${icon("TriangleAlert")}<div class="grow">${warning}${issues.map((k) => `<p>${esc(texts[k])}</p>`).join("")}</div>
      ${page === "settings" || issues.includes("launch") ? btn("page:logs", "Terminal", t("Журнал", "Logs"), "lite") : btn("page:settings", "Settings2", t("Настройки", "Settings"), "lite")}</section>`,
    );
  }
  cxhBridge.addEventListener("message", ({ data }) => {
    if (!Array.isArray(data.connectionIssues)) return;
    const keys = labels();
    issues = data.connectionIssues.filter((k) => Object.hasOwn(keys, k));
    paint();
  });
  function form(service) {
    return {
      service,
      source: $("#route").value,
      address:
        $("#route").value === "new" ? $("#route-address").value.trim() : "",
      check: $("#route-check")?.checked ?? false,
      poolVersion: m.network.poolVersion,
    };
  }
  function updateForm() {
    const route = $("#route");
    if (!route) return;
    const type = route.value;
    $("#route-fresh").hidden = type !== "new";
    $("#route-test").hidden = type === "direct";
    if ($("#route-check")) $("#route-check").disabled = type === "direct";
    $("#route-result").hidden = true;
    $("#route-result").textContent = "";
    $(".err").textContent = "";
  }
  function edit(service) {
    const n = m.network;
    const active = n[service + "Active"];
    const options = [
      ...(n[service] ? [["current", n[service]]] : []),
      ["new", t("Новый прокси", "New proxy")],
      ...n.saved.map((v) => [v.id, "#" + v.id + " · " + v.name]),
      ["direct", t("Без прокси", "Direct connection")],
    ];
    sheet(
      t("Прокси", "Proxy") +
        " · " +
        (service === "shop" ? "FunPay" : "Telegram"),
      `
      <label>${t("Подключение", "Connection")}<select id="route">${options.map(([id, text]) => `<option value="${esc(id)}" ${id === (active && n[service] ? "current" : "new") ? "selected" : ""}>${esc(text)}</option>`).join("")}</select></label>
      <div id="route-fresh"><label>${t("Адрес прокси", "Proxy address")}<input type="password" id="route-address" maxlength="1024" autocomplete="off" spellcheck="false" placeholder="socks5://login:password@192.0.2.1:1080"></label>
      <small>${t("IPv4 и порт. Поддерживаются HTTP, HTTPS, SOCKS5 и SOCKS5H.", "IPv4 and port. Supports HTTP, HTTPS, SOCKS5 and SOCKS5H.")}</small></div>
      ${service === "shop" ? `<label class="row route-check"><input id="route-check" type="checkbox" ${!active || n.check ? "checked" : ""}>${t("Проверять прокси при запуске бота", "Check proxy on bot startup")}</label>` : ""}
      <div class="actions">${btn("connection:probe-" + service, "Activity", t("Проверить", "Test"), "line", 'id="route-test"')}<small id="route-result" role="status" hidden></small></div>
      <small>${t("Проверка отправляет запрос через выбранный сервер. Сохранённые пароли не отображаются.", "Testing sends a request through the selected proxy. Saved passwords stay hidden.")}</small>`,
      t("Сохранить", "Save"),
      () => {
        const d = form(service);
        if (d.source === "new" && !d.address) {
          $(".err").textContent = error("proxyFormat");
          return;
        }
        run("proxy", d, saved);
      },
    );
    updateForm();
    $("#route").addEventListener("change", updateForm);
    $("#route-address").addEventListener("input", updateForm);
  }
  async function check(service, editing) {
    const data = editing ? form(service) : { service, source: "current" };
    const container = editing
      ? dialog
      : document.querySelector('[data-service="' + service + '"]');
    const result = editing
      ? $("#route-result")
      : container.querySelector('[role="status"]');
    const button = editing
      ? $("#route-test")
      : container.querySelector(".lite");
    const version = m.versions.proxy;
    result.textContent = t("Проверяем…", "Testing…");
    result.className = "";
    result.hidden = false;
    button.disabled = true;
    try {
      const answer = await inbox.request("proxyCheck", data);
      result.className = "good";
      result.textContent =
        t("Доступен", "Available") + " · " + answer.elapsed + t(" мс", " ms");
    } catch (e) {
      result.className = "warn";
      result.textContent = error(
        e === "proxyFormat" || e === "invalid"
          ? "proxyFormat"
          : e === "conflict"
            ? e
            : "proxy",
      );
    } finally {
      button.disabled = false;
      if (
        !result.isConnected ||
        version !== m.versions.proxy ||
        (editing && JSON.stringify(data) !== JSON.stringify(form(service)))
      )
        result.hidden = true;
    }
  }
  function command(key) {
    if (["login", "startBot"].includes(key))
      return run(
        "style",
        { lang: m.lang, theme: m.theme, [key]: !m[key] },
        saved,
      );
    if (["shop", "telegram"].includes(key)) return edit(key);
    const [action, service] = key.split("-");
    if (action === "test" || action === "probe")
      check(service, action === "probe");
  }
  return { layout, paint, command };
})();
