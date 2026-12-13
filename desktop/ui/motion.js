const motion = (() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const narrow = matchMedia("(max-width:760px)");
  const active = new Set();
  let paletteTimer;
  function allowed() {
    return (
      !reduce.matches &&
      !document.documentElement.classList.contains("no-motion")
    );
  }
  function apply(on) {
    document.documentElement.classList.toggle("no-motion", !on);
    if (!allowed()) {
      for (const effect of active) effect.cancel();
      document.documentElement.classList.remove("palette-change");
    }
  }
  function preference() {
    const os = reduce.matches;
    return `<button type="button" class="motion-pref" role="switch" aria-checked="${m.motion !== false && !os}" data-act="motion" ${os ? "disabled" : ""}>
      ${icon("Sparkles", 21)}<span class="grow"><strong>${t("Плавные анимации", "Smooth animations")}</strong><small>${os ? t("Отключены в настройках системы", "Disabled by system settings") : t("Переходы между разделами, окнами и диалогами", "Page, dialog and conversation transitions")}</small></span>${toggle(m.motion !== false && !os)}
    </button>`;
  }
  reduce.addEventListener("change", () => {
    apply(m.motion !== false);
    const target = $(".motion-pref");
    if (target) target.outerHTML = preference();
  });
  function play(
    el,
    frames,
    duration = 210,
    delay = 0,
    easing = "cubic-bezier(.2,.8,.25,1)",
  ) {
    if (!el || !allowed() || !el.animate) return;
    for (const animation of el.getAnimations())
      if (active.has(animation)) animation.cancel();
    const animation = el.animate(frames, {
      duration,
      easing,
      delay,
      fill: "backwards",
    });
    active.add(animation);
    animation.onfinish = animation.oncancel = () => active.delete(animation);
  }
  function enter(el, x = 0, y = 6, delay = 0) {
    play(
      el,
      [
        { opacity: 0.25, translate: `${x}px ${y}px` },
        { opacity: 1, translate: "0 0" },
      ],
      220,
      delay,
    );
  }
  function settleAt(target) {
    for (
      let node = target;
      node && node !== document.body;
      node = node.parentElement
    ) {
      for (const effect of node.getAnimations()) {
        if (
          active.has(effect) ||
          ["sheet-in", "phone-sheet"].includes(effect.animationName)
        )
          effect.finish();
      }
    }
  }
  function playRatios() {
    play(
      $(".ratios"),
      [
        { scale: "0.15 1", opacity: 0.35 },
        { scale: "1 1", opacity: 1 },
      ],
      410,
      55,
    );
  }
  function overview() {
    playRatios();
    play($(".hero .mascot"), [{ opacity: 0.45 }, { opacity: 1 }], 440);
  }
  function section(previous) {
    if (previous === page || !allowed()) return;
    const stack = $("#stage > .wrap > .stack");
    if (!stack) return;
    $(".quick-tabs")?.classList.add("moving");
    enter($(".header h1"), 0, 4);
    Array.from(stack.children)
      .slice(0, 5)
      .forEach((el, i) => enter(el, 0, 9, i * 28));
    if (page === "home") overview();
    const current = $("#rail .current .rune") || null;
    play(
      current,
      [{ scale: ".84" }, { scale: "1.09", offset: 0.6 }, { scale: "1" }],
      260,
    );
  }
  function palette() {
    if (!allowed()) return;
    clearTimeout(paletteTimer);
    document.documentElement.classList.add("palette-change");
    paletteTimer = setTimeout(
      () => document.documentElement.classList.remove("palette-change"),
      240,
    );
  }
  function spin(button, angle = 300) {
    play(
      button?.querySelector(".rune"),
      [{ rotate: `${-angle}deg` }, { rotate: "0deg" }],
      440,
    );
  }
  function step(index, old) {
    if (index !== old)
      enter($(".wizard .step:not([hidden])"), index > old ? 10 : -10, 0);
  }
  function notice() {
    const el = $("#toast");
    play(
      el,
      [
        { opacity: 0, translate: "0 12px", scale: ".98" },
        { opacity: 1, translate: "0 0", scale: "1" },
      ],
      240,
    );
  }
  function hideToast(el) {
    if (!allowed()) {
      el.hidden = true;
      return;
    }
    el.classList.add("leaving");
    el._fade = setTimeout(() => {
      el.hidden = true;
      el.classList.remove("leaving");
    }, 140);
  }
  function controls() {
    const switches = new Map();
    for (const node of document.querySelectorAll(
      "button[role=switch][data-act]",
    )) {
      switches.set(node.dataset.act, node.getAttribute("aria-checked"));
    }
    return switches;
  }
  function changed(before) {
    if (!allowed() || !before?.size) return;
    for (const node of document.querySelectorAll(
      "button[role=switch][data-act]",
    )) {
      const prev = before.get(node.dataset.act);
      if (prev !== undefined && prev !== node.getAttribute("aria-checked")) {
        const target = node.querySelector(".toggle");
        target?.classList.add("flipped");
        target?.addEventListener(
          "animationend",
          () => target.classList.remove("flipped"),
          { once: true },
        );
      }
    }
  }
  function dock() {
    return `<div class="quick-tabs" role="navigation" aria-label="${t("Быстрый доступ", "Quick access")}">${[
      "home",
      deviceApp ? "ledger" : "messages",
      deviceApp ? "stock" : "orders",
      "menu",
    ]
      .map((k) => {
        const [glyph, label] =
          k === "menu" ? ["Menu", t("Ещё", "More")] : pages()[k];
        const current =
          k === "menu"
            ? !(deviceApp ? ["home", "ledger", "stock"] : ["home", "messages", "orders"]).includes(page)
            : page === k;
        return `<button type="button" data-quick="${k}" ${current ? 'aria-current="page"' : ""}><span>${icon(glyph, 21)}</span>${k === "messages" ? t("Чаты", "Chats") : label}</button>`;
      })
      .join("")}</div>`;
  }
  function unread(total) {
    const chats = document.querySelector('[data-quick="messages"] span');
    if (!chats) return;
    if (total) chats.dataset.count = total > 99 ? "99+" : String(total);
    else delete chats.dataset.count;
  }
  function chat(forward) {
    if (narrow.matches)
      enter($(forward ? ".conversation" : ".people"), forward ? 12 : -12, 0);
    else if (forward) enter($("#conversation"), 0, 5);
  }
  function incoming(el, rows, place, atEnd, filter) {
    const newest = rows.at(-1)?.id;
    const previous = el._lastSeen;
    if (!filter) el._lastSeen = newest;
    if (
      !newest ||
      filter ||
      !previous ||
      newest <= previous ||
      place === "prepend" ||
      place === "start" ||
      !atEnd ||
      !allowed()
    )
      return;
    let node = el.lastElementChild;
    for (
      let i = 0;
      i < 3 &&
      node?.classList.contains("letter") &&
      rows.at(-i - 1)?.id > previous;
      i++, node = node.previousElementSibling
    ) {
      play(
        node,
        [
          {
            opacity: 0.3,
            translate:
              (node.classList.contains("mine") ? "5px" : "-5px") + " 7px",
          },
          { opacity: 1, translate: "0 0" },
        ],
        215,
      );
    }
  }
  return {
    settleAt,
    apply,
    allowed,
    preference,
    enter,
    section,
    palette,
    spin,
    step,
    notice,
    hideToast,
    controls,
    changed,
    dock,
    unread,
    chat,
    incoming,
    playRatios,
  };
})();
