const desktopUpdates = (() => {
  let state = { current: "", enabled: true, next: "", phase: "idle" };
  const labels = () => ({
    idle: state.enabled
      ? t(
          "Проверяем при запуске и каждые 6 часов.",
          "Checks on startup and every 6 hours.",
        )
      : t("Автоматическая проверка выключена.", "Automatic checks are off."),
    checking: t("Проверяем релизы на GitHub…", "Checking GitHub releases…"),
    current: t("Установлена последняя версия.", "You’re up to date."),
    loading: t(
      "Загружаем обновление и проверяем подпись…",
      "Downloading and verifying the signature…",
    ),
    available: t("Доступна версия ", "Version available · ") + state.next,
    ready:
      t("Версия ", "Version ") +
      state.next +
      t(
        " установится при выходе из панели.",
        " will install when you quit the app.",
      ),
    offline: t(
      "Нет связи с GitHub. Повторите проверку позже.",
      "GitHub is unavailable. Try again later.",
    ),
    signature: t(
      "Проверка обновления не пройдена. Установка отменена.",
      "Verification failed. The update was cancelled.",
    ),
    disk: t(
      "Не удалось обновить приложение. Проверьте доступ к папке.",
      "Could not update the app. Check folder permissions.",
    ),
  });
  const command = (op) =>
    window.chrome.webview.postMessage({
      id: ++seq,
      action: "desktopUpdate",
      op,
    });
  function layout() {
    const busy = ["checking", "loading"].includes(state.phase);
    const ready = state.phase === "ready";
    const failed = ["offline", "signature", "disk"].includes(state.phase);
    const action = ready
      ? [
          "restart",
          "RefreshCw",
          t("Обновить и перезапустить", "Update and restart"),
        ]
      : state.phase === "available"
        ? ["download", "Archive", t("Загрузить", "Download")]
        : [
            "check",
            "RefreshCw",
            t("Проверить обновления", "Check for updates"),
          ];
    return `<section class="panel pad stack" id="desktop-updates">
      <div class="between"><div class="grow"><h2>${t("Обновления", "Updates")}</h2><small>CXH FP Desktop ${esc(state.current)} · Windows x64</small></div>
      <button type="button" class="lite" data-act="update:toggle" role="switch" aria-checked="${state.enabled}" aria-label="${t("Автообновление", "Automatic updates")}" ${busy ? "disabled" : ""}>${toggle(state.enabled)}</button></div>
      <p>${t("Панель скачивает подписанные обновления в фоне и устанавливает их при полном выходе. Бот продолжает работать. Ядро обновляется отдельно.", "The panel downloads signed updates in the background and installs them on exit. The bot keeps running. Core updates separately.")}</p>
      <div class="actions"><div class="row grow update-note ${failed ? "warn" : ready || state.phase === "current" ? "good" : ""}" role="status">${icon(failed ? "CircleAlert" : ready || state.phase === "current" ? "CircleCheck" : busy ? "RefreshCw" : "Clock", 18)}<span>${esc(labels()[state.phase])}</span></div>
      ${btn("update:" + action[0], action[1], action[2], ready ? "primary" : "line", busy ? "disabled" : "")}</div>
    </section>`;
  }
  function mark() {
    const link = $('#rail [data-act="page:settings"]');
    if (link)
      link.classList.toggle(
        "update-ready",
        state.phase === "ready" || state.phase === "available",
      );
  }
  window.chrome.webview.addEventListener("message", ({ data }) => {
    if (!data.desktopUpdate) return;
    const was = state.phase;
    state = data.desktopUpdate;
    const target = $("#desktop-updates");
    if (target) {
      const active = target.contains(document.activeElement)
        ? document.activeElement.dataset.act
        : "";
      target.outerHTML = layout();
      if (active)
        document
          .querySelector(`[data-act="${active}"]`)
          ?.focus({ preventScroll: true });
    }
    mark();
    if (state.phase === "ready" && was !== "ready")
      toast(labels().ready, "done");
  });
  command("state");
  return { layout, command, mark };
})();
