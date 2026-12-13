(async function test() {
  const checkPortrait = inbox.portraitURL;
  inbox.portraitURL = (raw) => {
    const src = checkPortrait(raw);
    const id =
      /^https:\/\/sfunpay\.com\/s\/avatar\/test\/cxh-qa-(\d+)\.jpg$/.exec(
        src,
      )?.[1];
    if (!id) return "";
    const palette = [
      ["#d88670", "#352c48"],
      ["#77ded1", "#264773"],
      ["#bd9cfa", "#303452"],
      ["#ffbe67", "#994044"],
      ["#83c5fa", "#253b64"],
      ["#6ddfb0", "#153a4a"],
    ];
    const [base, shade] = palette[id % palette.length];
    const shape =
      id === "91"
        ? '<text x="50" y="71" text-anchor="middle" font-family="Segoe UI, sans-serif" font-weight="600" font-size="62" fill="white">Т</text>'
        : `<circle cx="50" cy="104" r="36" fill="${shade}"/><path d="M22 50V26l14 7Q50 25 64 33L78 26V50A28 24 0 0 1 22 50" fill="#fff3de"/><g fill="${shade}"><circle cx="39" cy="48" r="4"/><circle cx="61" cy="48" r="4"/><path d="M45 55h10l-5 5z"/></g>`;
    return (
      "data:image/svg+xml," +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><linearGradient id="t" x2="0.5" y2="1"><stop stop-color="${base}"/><stop offset="1" stop-color="${shade}"/></linearGradient></defs><rect width="100" height="100" fill="url(#t)"/>${shape}</svg>`,
      )
    );
  };

  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const checks = [];
  let jsFault = "";
  window.addEventListener("error", (e) => {
    if (e.message) jsFault = e.lineno + " " + e.message;
  });
  const expect = (ok, id) => {
    if (!ok || jsFault) throw new Error(id + " " + jsFault);
    checks.push(id);
  };
  const settle = async () => {
    for (let i = 0; i < 400 && pending; i++) await pause(30);
    await pause(50);
  };
  const click = async (act) => {
    const el = document.querySelector('[data-act="' + act + '"]');
    if (!el) throw Error("missing " + act);
    el.click();
    await settle();
  };
  const commit = async () => {
    $("#commit").click();
    $("#commit").click();
    await settle();
  };
  const input = (key, val) => {
    $("#" + key).value = val;
    $("#" + key).dispatchEvent(new Event("input", { bubbles: true }));
  };
  const arrow = (toggle, key) =>
    toggle.dispatchEvent(
      new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true }),
    );
  const choose = async (id, value, keyboard = false) => {
    const toggle = $("#" + id + "-toggle"),
      field = $("#" + id);
    expect(
      toggle?.getAttribute("role") === "combobox" && field.hidden,
      "custom " + id,
    );
    toggle.focus();
    toggle.click();
    const list = $("#" + id + "-options");
    expect(
      list?.getAttribute("role") === "listbox" &&
        toggle.getAttribute("aria-expanded") === "true",
      "menu " + id,
    );
    const box = list.getBoundingClientRect();
    expect(
      box.left >= 0 &&
        box.right <= innerWidth &&
        box.top >= 0 &&
        box.bottom <= innerHeight,
      "fits " + id + " " + [box.left,box.top,box.right,box.bottom,innerWidth,innerHeight,toggle.getBoundingClientRect().top,getComputedStyle(dialog).translate].join("/"),
    );
    const index = Array.from(field.options).findIndex(
      (opt) => opt.value === value,
    );
    if (keyboard) {
      arrow(toggle, "Home");
      for (let n = 0; n < index; n++) arrow(toggle, "ArrowDown");
      arrow(toggle, "Enter");
    } else list.children[index].click();
    await settle();
    expect(!choices.active() && field.value === value, "choice " + id);
  };
  const go = async (key) => {
    if (innerWidth <= 950 && !document.body.classList.contains("menu"))
      await click("menu");
    await click("page:" + key);
    expect($("h1").textContent === pages()[key][1], "page " + key);
  };
  function checkShopBanner(id) {
    const hero = $(".hero");
    const art = $(".hero .mascot");
    const box = hero.getBoundingClientRect();
    const scene = art.getBoundingClientRect();
    const buttons = Array.from(hero.querySelectorAll(".actions button"));
    expect(
      getComputedStyle(art).backgroundImage.startsWith('url("data:image/jpeg;base64,') &&
        scene.width > 0 &&
        scene.height > 0,
      "embedded store illustration " + id,
    );
    expect(
      buttons.length === 2 &&
        buttons.every((button) => {
          const rect = button.getBoundingClientRect();
          return (
            rect.width > 0 &&
            button.scrollWidth <= button.clientWidth + 1 &&
            rect.left >= box.left &&
            rect.right <= box.right &&
            rect.bottom <= box.bottom &&
            (rect.top >= scene.bottom || rect.right <= box.left + box.width * 0.56 + 1)
          );
        }),
      "shop controls fit beside or below illustration " + id,
    );
  }
  function checkRows(id) {
    const groups = document.querySelectorAll(".entries:has(>button.entry)");
    for (const group of groups) {
      const box = group.getBoundingClientRect();
      let previous = box.top - 4;
      for (const row of group.querySelectorAll("button.entry:not([hidden])")) {
        const r = row.getBoundingClientRect();
        const style = getComputedStyle(row);
        if (!r.width) continue;
        expect(
          r.left - box.left >= 7 &&
            box.right - r.right >= 7 &&
            r.top - previous >= 3 &&
            r.bottom <= box.bottom &&
            parseFloat(style.borderRadius) > 0 &&
            style.userSelect === "none" &&
            style.boxShadow === "none" &&
            parseFloat(style.outlineWidth) === 0 &&
            parseFloat(style.borderTopWidth) === 0 &&
            getComputedStyle(row, "::before").content === "none" &&
            getComputedStyle(row, "::after").content === "none" &&
            row.scrollWidth <= row.clientWidth + 1,
          "inset " +
            id +
            " " +
            row.dataset.act +
            " " +
            [
              style.boxShadow,
              style.outlineWidth,
              style.outlineStyle,
              matchMedia("(forced-colors: active)").matches,
              style.borderTopWidth,
              getComputedStyle(row, "::before").content,
              getComputedStyle(row, "::after").content,
              style.userSelect,
              style.borderRadius,
              row.scrollWidth,
              row.clientWidth,
              r.left - box.left,
              box.right - r.right,
              r.top - previous,
              box.bottom - r.bottom,
            ].join("/"),
        );
        previous = r.bottom;
      }
    }
  }
  const fits = (id) =>
    expect(
      document.documentElement.scrollWidth <= window.innerWidth,
      "width " + id,
    );
  await settle();
  if (!m.root?.includes("desktop-qa-run-")) return;
  try {
    expect(!m.configured, "clean start");
    checkShopBanner("setup");
    for (let i = 0; i < 80 && !$(".project-note"); i++) await pause(25);
    await settle();
    const projectToday = m.notify.projectDay;
    const projectDate = new Date();
    expect(
      m.notify.projectLinks &&
        projectToday ===
          projectDate.getFullYear() * 10000 +
            (projectDate.getMonth() + 1) * 100 +
            projectDate.getDate() &&
        $(".project-note")?.textContent.includes("COXERHUB"),
      "daily project reminder in local time",
    );
    fits("daily project reminder");
    const linkRequests = [];
    const realRequest = inbox.request;
    inbox.request = async (mode, params) => linkRequests.push([mode, params.url]);
    try {
      await click("notice:channel");
      expect(
        linkRequests.length === 1 &&
          linkRequests[0][0] === "link" &&
          linkRequests[0][1] === "https://t.me/coxerhub_ch" &&
          !$(".project-note"),
        "links channel opens only on click",
      );
    } finally {
      inbox.request = realRequest;
    }
    render();
    await pause(85);
    expect(!$(".project-note"), "same day after remount");
    const realDate = window.Date;
    const tomorrow = new realDate();
    tomorrow.setDate(tomorrow.getDate() + 1);
    try {
      window.Date = class extends realDate {
        constructor(...args) {
          super(...(args.length ? args : [tomorrow.getTime()]));
        }
      };
      window.dispatchEvent(new Event("focus"));
      for (let i = 0; i < 80 && !$(".project-note"); i++) await pause(25);
      await settle();
      expect(
        document.querySelectorAll(".project-note").length === 1 &&
          m.notify.projectDay !== projectToday,
        "new local day without restart",
      );
      await click("notice:dismiss");
      window.dispatchEvent(new Event("focus"));
      await pause(80);
      expect(!$(".project-note"), "closed until next day");
    } finally {
      window.Date = realDate;
    }
    window.dispatchEvent(new Event("focus"));
    for (let i = 0; i < 80 && !$(".project-note"); i++) await pause(25);
    await settle();
    await click("notice:dismiss");

    const icons = document.createElement("div");
    icons.style.cssText =
      "position:fixed;inset:0;pointer-events:none;opacity:0";
    icons.innerHTML = Array.from(runeKeys, (key) => icon(key, 24)).join("");
    document.body.append(icons);
    await pause(40);
    expect(
      runeKeys.size >= 60 && icons.childElementCount === runeKeys.size,
      "embedded Rune sheet",
    );
    for (const glyph of icons.children) {
      const ref = glyph.querySelector("use")?.getAttribute("href");
      const box = glyph.getBBox();
      expect(
        ref?.startsWith("#rune-") &&
          document.querySelector(ref)?.dataset.source &&
          box.width > 0 &&
          box.height > 0,
        "Rune glyph " + ref,
      );
    }
    icons.remove();
    const navIcons = Array.from(
      document.querySelectorAll('#rail [data-act^="page:"] .rune use'),
      (node) => node.getAttribute("href"),
    );
    expect(
      new Set(navIcons).size === Object.keys(pages()).length,
      "distinct Rune navigation icons",
    );
    expect(
      checkPortrait("//sfunpay.com/s/avatar/sample.jpg") ===
        "https://sfunpay.com/s/avatar/sample.jpg" &&
        checkPortrait("https://funpay.com'/img/avatar.png'") ===
          "https://funpay.com/img/avatar.png" &&
        !checkPortrait("https://sfunpay.com.example.org/test.jpg") &&
        !checkPortrait("data:image/png;base64,test"),
      "allowed photo sources",
    );
    await click("setup");
    expect(dialog.open && step === 0, "inline wizard");
    const advance = async () => {
      $("#commit").click();
      await settle();
    };
    await advance();
    expect(step === 0 && $(".err").textContent, "account validation");
    input("account", "X".repeat(32));
    await advance();
    expect(step === 1, "account step");
    await advance();
    expect(step === 1 && $(".err").textContent, "telegram validation");
    input("bot", "00000:" + "x".repeat(32));
    await advance();
    expect(step === 2, "telegram step");
    await advance();
    expect(step === 2 && $(".err").textContent, "password validation");
    const dummy = "Demo" + Date.now();
    input("password", dummy);
    input("repeat", "mismatch");
    await advance();
    expect($(".err").textContent === setupMessages().repeat, "mismatch");
    input("repeat", dummy);
    await advance();
    expect(step === 3, "password step");
    input("shopProxy", "wrong");
    await advance();
    expect(step === 3 && $(".err").textContent, "proxy validation");
    input("shopProxy", "");
    await advance();
    expect(step === 4, "review");
    await click("back");
    expect(step === 3, "back");
    await advance();
    expect(!$("#review").textContent.includes(dummy), "review privacy");
    await advance();
    expect(
      !dialog.open && m.configured,
      "configured " + ($(".err")?.textContent || ""),
    );
    expect(
      !JSON.stringify(m).includes(dummy) &&
        !JSON.stringify(m).includes("X".repeat(32)),
      "no secrets in view",
    );
    await go("home");
    expect(true, "viewport " + innerWidth + "x" + innerHeight);
    fits("home");
    checkShopBanner("configured");
    const dockVisible = innerWidth <= 760 && innerHeight > 540;
    expect(
      Boolean($(".quick-tabs").offsetWidth) === dockVisible,
      "adaptive navigation",
    );
    if (dockVisible) {
      $('[data-quick="orders"]').click();
      await settle();
      expect(
        page === "orders" &&
          $('[data-quick="orders"]').getAttribute("aria-current") === "page",
        "quick orders",
      );
      $('[data-quick="menu"]').click();
      await settle();
      expect(
        document.body.classList.contains("menu") && $(".wrap").inert,
        "drawer on top",
      );
      await click("page:home");
      expect(
        !document.body.classList.contains("menu") && !$(".wrap").inert,
        "drawer restores interaction",
      );
    }
    await click("start");
    expect(dialog.open, "launch confirmation");
    const bounds = dialog.getBoundingClientRect();
    expect(
      bounds.width <= innerWidth && bounds.height <= innerHeight,
      "dialog fits viewport",
    );
    await click("close");
    await go("messages");
    const until = async (test, id) => {
      for (let n = 0; n < 150 && !test(); n++) await pause(45);
      expect(test(), id);
    };
    const mailClick = async (key) => {
      const target = $(`[data-mail="${key}"]`);
      if (!target) throw Error("no " + key);
      target.click();
      await pause(90);
    };
    await until(
      () => document.querySelectorAll(".peer").length === 6,
      "contact list",
    );
    fits("mail");
    expect(
      $('[data-peer="12"] .portrait img') &&
        !$('[data-peer="11"] .portrait img') &&
        $('[data-peer="11"] .portrait').textContent === "D",
      "chat photos and initials",
    );
    const peers = () =>
      Array.from(
        document.querySelectorAll(".peer"),
        (el) => el.dataset.peer,
      ).join(",");
    await choose("sort", "oldest");
    expect(peers() === "11,10,9,8,7,12", "oldest by source order");
    await choose("sort", "online");
    expect(peers().startsWith("12,7,10,"), "online first");
    await choose("sort", "name-desc", true);
    expect(peers().startsWith("8,12,"), "chat reverse alphabet");
    await choose("sort", "unread");
    expect(peers().startsWith("7,9,12,"), "stable unread priority");
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "а",
        code: "KeyF",
        ctrlKey: true,
        cancelable: true,
      }),
    );
    expect(
      document.activeElement.id === "peerSearch",
      "Ctrl F with Cyrillic layout",
    );
    await mailClick("unread");
    expect(document.querySelectorAll(".peer").length === 2, "unread filter");
    await mailClick("all");
    input("peerSearch", "north");
    expect(document.querySelectorAll(".peer").length === 1, "contact search");
    input("peerSearch", "");
    $('[data-peer="12"]').click();
    await until(
      () => document.querySelectorAll(".letter").length === 4,
      "history",
    );
    expect(
      $(".notice") && $(".letter time").textContent === "15:45:56",
      "system time",
    );
    expect(
      $(".letter.mine") && $("#timeline").textContent.includes("Автоответ"),
      "auto reply",
    );
    const chatGeometry = () => {
      expect(
        !$(".quick-tabs").offsetWidth &&
          $("#timeline").clientHeight > 44 &&
          $(".composer").getBoundingClientRect().bottom <= innerHeight + 12,
        "chat visible above input",
      );
      expect(
        $(".conversation").scrollWidth <= $(".conversation").clientWidth + 1,
        "chat width",
      );
      const mine = $(".letter.mine"),
        peer = $(".letter.incoming");
      const selfBounds = mine.getBoundingClientRect(),
        otherBounds = peer.getBoundingClientRect();
      expect(
        selfBounds.right > otherBounds.right &&
          selfBounds.left > otherBounds.left &&
          mine.querySelector(".portrait").getBoundingClientRect().left >=
            mine.querySelector(".letter-content").getBoundingClientRect()
              .right &&
          peer.querySelector(".portrait").getBoundingClientRect().right <=
            peer.querySelector(".letter-content").getBoundingClientRect().left,
        "outgoing right and incoming left",
      );
      expect(
        $("#timeline").scrollWidth <= $("#timeline").clientWidth + 1,
        "conversation fits",
      );
    };
    chatGeometry();
    await until(
      () =>
        $(".peer-profile img")?.naturalWidth &&
        $(".letter.mine .portrait img")?.naturalWidth &&
        $(".letter.incoming .portrait img")?.naturalWidth,
      "loaded header and both participant photos",
    );
    expect(
      $(".letter.mine .portrait img").src !==
        $(".letter.incoming .portrait img").src &&
        $(".letter.incoming .portrait img").src ===
          $(".peer-profile img").src &&
        !$(".letter.notice .portrait"),
      "correct chat photo owner",
    );
    const card = async (target, result, why) => {
      const button = $(target);
      expect(!!button, "clickable " + why);
      button.click();
      await until(
        () => dialog.open && ($("#chat-card " + result) || $(".card-error")),
        why,
      );
      expect(
        $("#chat-card " + result),
        why + " " + ($(".card-error p")?.textContent || "content"),
      );
      expect(
        dialog.scrollWidth <= dialog.clientWidth + 1 &&
          $("#chat-card").scrollWidth <= $("#chat-card").clientWidth + 1,
        "fits " +
          why +
          " " +
          [
            dialog.scrollWidth,
            dialog.clientWidth,
            $("#chat-card").scrollWidth,
            $("#chat-card").clientWidth,
          ].join("/"),
      );
    };
    expect(
      $(".notice-order").textContent === "оплатил заказ #DEMO0042" &&
        $(".notice-user").dataset.key === "self",
      "order and user links",
    );
    const scrollBefore = $("#timeline").scrollTop;
    input("draft", "card draft");
    await card(".notice-order", ".deal-hero", "open purchase");
    expect(
      $("#modal-title").textContent.includes("#DEMO0042") &&
        $(".card-value").textContent.includes("149,90") &&
        $(".card-status").textContent === "Завершён" &&
        $(".card-stars").textContent.includes("5 / 5") &&
        $(".item-params")?.textContent.includes("GameFox_7") &&
        $(".card-product").textContent.includes("30 дней") &&
        !dialog.textContent.includes("NOT_FOR_DISPLAY"),
      "exact purchase details",
    );
    expect(
      $(".card-jump").dataset.jump === "self" && $(".card-out"),
      "correct buyer and external link",
    );
    expect(
      $(".card-jump[data-jump=self] img")?.src === $(".letter.mine img").src &&
        $(".card-jump[data-jump=peer] img")?.src === $(".peer-profile img").src,
      "buyer and seller photos",
    );
    await card("[data-jump=peer]", ".profile-hero", "jump to seller");
    expect(
      $(".card-photo img")?.src === $(".peer-profile img").src,
      "profile photo",
    );
    expect(
      $(".profile-hero").textContent.includes("Northwind") &&
        $(".card-stats strong").textContent === "1" &&
        $(".card-order").textContent === "#DEMO0042",
      "profile tied to member, not chat ID",
    );
    await card("[data-return]", ".deal-hero", "back to order");
    await click("close");
    expect(
      $("#timeline").scrollTop === scrollBefore &&
        $("#draft").value === "card draft",
      "card leaves scroll and draft intact",
    );
    input("draft", "");
    await card(".notice .letter-body", ".deal-hero", "entire payment panel");
    await click("close");
    await card(".notice-user", ".profile-hero", "profile in text");
    expect($(".card-stats strong").textContent === "91", "own profile");
    await click("close");
    await card(".letter.mine .letter-face", ".profile-hero", "outgoing avatar");
    expect(
      $(".card-stats strong").textContent === "91" &&
        $(".card-photo img")?.src === $(".letter.mine img").src,
      "own photo and profile",
    );
    await click("close");
    await card(".author-link", ".profile-hero", "message author");
    await card(".card-order", ".deal-hero", "related order");
    await click("close");
    await card(".peer-profile", ".profile-hero", "profile from header");
    await click("close");
    const selection = getSelection();
    selection.selectAllChildren($(".letter .letter-body"));
    $(".notice .letter-body").click();
    expect(!dialog.open, "selecting notice text does not open it");
    const selectedText = selection.toString();
    await inbox.refresh(true);
    await pause(120);
    expect(
      selectedText && selection.toString() === selectedText,
      "message selection through refresh",
    );
    selection.removeAllRanges();
    await mailClick("older");
    await until(
      () => document.querySelectorAll(".letter").length === 7,
      "earlier messages",
    );
    await card(
      '.notice-order[data-key="SALE0003"]',
      ".deal-hero",
      "older sale",
    );
    expect(
      $(".card-jump").dataset.jump === "peer" &&
        $(".card-status").textContent === "Оплачен" &&
        $(".card-product").textContent.includes("<b>") &&
        !$(".card-product b"),
      "sale participants and escaped details",
    );
    await click("close");
    await card(
      '.notice-order[data-key="MISS0001"]',
      ".card-error",
      "offline order",
    );
    expect($("[data-repeat]") && $(".card-out"), "retry and FunPay fallback");
    await click("close");
    $('.notice-order[data-key="WAIT0001"]').click();
    expect(dialog.open && $(".card-wait"), "order loading state");
    await click("close");
    await card(
      ".peer-profile",
      ".profile-hero",
      "profile survives late order result",
    );
    expect(!$(".deal-hero"), "old response discarded");
    await click("close");
    await mailClick("find");
    input("threadSearch", "подскажите");
    expect(document.querySelectorAll(".letter").length === 1, "search in chat");
    await mailClick("find");
    await mailClick("notify");
    await until(
      () => $('[data-mail="notify"]').getAttribute("aria-pressed") === "false",
      "mute",
    );
    await mailClick("notify");
    await until(
      () => $('[data-mail="notify"]').getAttribute("aria-pressed") === "true",
      "unmute",
    );
    input("draft", "TEST_UI");
    const draft = $("#draft");
    draft.setSelectionRange(1, 5);
    await click("theme");
    await click("theme");
    expect(
      $("#draft") === draft &&
        draft.selectionStart === 1 &&
        draft.selectionEnd === 5,
      "theme preserves draft selection",
    );
    if (innerWidth > 760) {
      $('[data-peer="12"]').click();
      await choose("sort", "name-asc");
      expect(
        $("#draft") === draft &&
          draft.value === "TEST_UI" &&
          draft.selectionStart === 1 &&
          draft.selectionEnd === 5 &&
          $(".peer").dataset.peer === "7",
        "sort keeps draft and selection",
      );
    }
    const transfer = () => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], "тест.png", { type: "image/png" }));
      return transfer;
    };
    const canvas = document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 32;
    const blob = await new Promise((r) => canvas.toBlob(r));

    $("#choose").files = transfer().files;
    $("#choose").dispatchEvent(new Event("change", { bubbles: true }));
    await until(() => $("#media img"), "file preview");
    await mailClick("zoom");
    expect(dialog.open && $(".large-preview"), "zoom");
    await click("close");
    await mailClick("remove");
    expect(!$("#media img"), "remove");
    $("#draft").dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer(),
        bubbles: true,
        cancelable: true,
      }),
    );
    await until(() => $("#media img"), "paste");
    const media = $("#media img");
    await card(
      '.notice-order[data-key="DEMO0042"]',
      ".deal-hero",
      "open with attachment",
    );
    await click("close");
    expect(
      $("#media img") === media && $("#draft").value === "TEST_UI",
      "attachment survives order dialog",
    );
    $('[data-peer="7"]').click();
    await until(() => $(".letter"), "second chat");
    expect(!$("#draft").value && !$("#media img"), "separate draft");
    expect(
      !$(".notice-order") && !$(".letter-body[data-mail=order]"),
      "ordinary hash text is not an order",
    );
    const refused = await inbox
      .request("chatOrder", { peer: 7, name: "Andromeda", order: "DEMO0042" })
      .catch((code) => code);
    expect(refused === "changed", "prevent cross-conversation lookup");
    await card(".peer-profile", ".profile-hero", "different profile");
    expect($(".card-stats strong").textContent === "2", "no profile mix-up");
    await click("close");
    expect(
      !$(".letter b") && $(".letter").textContent.includes("<b>"),
      "escaped text",
    );
    $('[data-peer="12"]').click();
    await pause(210);
    expect(
      $("#draft").value === "TEST_UI" && $("#media img"),
      "draft restored",
    );
    const submitMsg = $('[data-mail="send"]');
    submitMsg.click();
    submitMsg.click();
    await until(
      () => $("#draft").value === "" && !$("#media img"),
      "text and image",
    );
    expect(
      $("#timeline").textContent.split("TEST_UI").length === 2,
      "one text",
    );
    expect(
      $("#timeline").textContent.split("Тест PNG").length === 2,
      "one attachment",
    );
    input("draft", "TEST_FAILURE");
    $(".composer").dispatchEvent(
      new DragEvent("drop", {
        dataTransfer: transfer(),
        bubbles: true,
        cancelable: true,
      }),
    );
    await until(() => $("#media img"), "drop");
    $("#draft").dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    await until(() => !$("#chatWarning").hidden, "partial failure");
    expect(
      !$("#media img") && $("#draft").value === "TEST_FAILURE",
      "no image resend",
    );
    await mailClick("dismiss");
    const bad = new DataTransfer();
    bad.items.add(new File(["test"], "test.pdf", { type: "application/pdf" }));
    $("#choose").files = bad.files;
    $("#choose").dispatchEvent(new Event("change", { bubbles: true }));
    await until(
      () => !$("#chatWarning").hidden && !$("#media img"),
      "reject unsupported file",
    );
    input("draft", "");
    await mailClick("dismiss");

    await go("home");
    await until(
      () => $('button[data-act="sales:"] b')?.textContent === "45",
      "all pages, no duplicate sale",
    );
    const stat = (key) => $('[data-act="sales:' + key + '"] b')?.textContent;
    expect(
      stat("PAID") === "2" &&
        stat("CLOSED") === "41" &&
        stat("REFUNDED") === "2",
      "paid closed refunds",
    );
    expect(
      $(".seller").textContent.includes("Тестовый магазин") &&
        $(".seller-info").textContent.includes("38"),
      "shop identity and listings",
    );
    expect(
      $(".confirmed-total strong").textContent.replace(/\s/g, "") ===
        "6086,50₽",
      "completed order value in kopecks",
    );
    await click("funds");
    expect(
      dialog.open &&
        $(".balances").textContent.includes("281,25") &&
        $(".balances").textContent.includes("EUR"),
      "available balances",
    );
    await click("close");
    await click("period:7");
    expect(+stat("") > 0 && +stat("") <= 14, "period");
    await click("period:0");
    await click("sales:PAID");
    expect(
      page === "orders" &&
        $("#filter").value === "PAID" &&
        document.querySelectorAll(".sale").length === 2,
      "status deep link",
    );
    const currentQuery = $("#query");
    input("query", "indigo");
    currentQuery.setSelectionRange(2, 5);
    await sales.refresh();
    await pause(80);
    expect(
      $("#query") === currentQuery &&
        currentQuery.selectionStart === 2 &&
        currentQuery.selectionEnd === 5 &&
        $("#filter").value === "PAID",
      "sales refresh retains search selection",
    );
    await click("clear-search");
    expect($(".sale .portrait img"), "buyer photo in sale row");
    await click("sale:SALE0000");
    await until(()=>$(".item-params")?.textContent.includes("GameFox_7"),"sale character");
    expect($(".buyer-identity .portrait img"), "buyer photo in sale details");
    expect(
      dialog.open &&
        $(".sale-text").textContent.includes("<b>&") &&
        !$(".sale-text b"),
      "safe sale detail",
    );
    await click("close");
    await click("reset-filter");
    await click("turn:next");
    expect(document.querySelectorAll(".sale").length === 5, "last sales page");
    const firstSale = () => $(".sale").dataset.act;
    await choose("sort", "price-desc", true);
    expect(
      document.querySelectorAll(".sale").length === 40 &&
        firstSale() === "sale:SALE0044",
      "sort before pagination, reset page",
    );
    expect(document.activeElement.id === "sort-toggle", "retain picker focus");
    expect(
      document.querySelectorAll("#sort-toggle .sort-glyph .rune").length ===
        1 &&
        $("#sort-toggle .sort-glyph use")?.getAttribute("href") ===
          "#rune-ArrowUpDown",
      "single Rune sorting glyph",
    );
    await click("turn:next");
    expect(firstSale() === "sale:SALE0004", "second page in price order");
    await click("turn:prev");
    await choose("sort", "price-asc");
    expect(firstSale() === "sale:SALE0000", "ascending price");
    const multi = [
      { currency: "USD", cents: 2n },
      { currency: "RUB", cents: 9007199254740993n },
      { currency: "RUB", cents: 9007199254740992n },
      { currency: "EUR", cents: 1n },
    ];
    const byCurrency = ordering.sorted("sales", multi);
    expect(
      byCurrency[0] === multi[2] &&
        byCurrency[1] === multi[1] &&
        byCurrency[2] === multi[0] &&
        byCurrency[3] === multi[3],
      "exact cents and separate currencies",
    );
    await choose("sort", "buyer-asc");
    expect(firstSale() === "sale:SALE0002", "buyer order, tie by date");
    await choose("sort", "active");
    expect(
      document.querySelectorAll(".sale")[1].dataset.act === "sale:SALE0003",
      "in progress priority",
    );
    await choose("sort", "oldest");
    expect(firstSale() === "sale:SALE0044", "oldest order first");
    input("query", "indigo");
    expect(document.querySelectorAll(".sale").length === 12, "search by buyer");
    await click("clear-search");
    await choose("filter", "CLOSED", true);
    expect($("#matches").textContent === "41 / 45", "sales status");
    input("query", "indigo");
    const sortedInput = $("#query");
    sortedInput.setSelectionRange(1, 4);
    await choose("sort", "price-desc");
    expect(
      $("#query") === sortedInput &&
        $("#query").selectionStart === 1 &&
        $("#query").selectionEnd === 4 &&
        $("#filter").value === "CLOSED" &&
        firstSale() === "sale:SALE0040",
      "combining sort, search and status",
    );
    await click("origin:local");
    expect($("#sort").value === "recent", "independent bot history");
    await click($("#results .entry").dataset.act);
    expect(dialog.innerText.includes("PAID"), "history");
    await click("close");
    input("query", "unrelated");
    expect(!$("#nomatch").hidden, "no match");
    input("query", "TEST123");
    expect($("#nomatch").hidden, "search");
    await choose("filter", "PAID", true);
    expect(!$(".entry").hidden, "order filter");
    await choose("sort", "attention");
    expect(
      $(".entry").hidden &&
        $(".entry:not([hidden])").textContent.includes("TEST123"),
      "sort matches correct status",
    );
    await click("reset-filter");
    expect($(".entry").textContent.includes("OLD222"), "prioritise review");
    await click($(".entry").dataset.act);
    expect(
      dialog.open && $("#modal-title").textContent.includes("OLD222"),
      "sorted order detail",
    );
    await click("close");
    await click("origin:funpay");
    expect(
      $("#sort").value === "price-desc" && firstSale() === "sale:SALE0044",
      "restore FunPay sorting",
    );
    await click("origin:purchases");
    await until(()=>document.querySelectorAll(".sale").length===2, "purchases loaded");
    expect($(".sale-caption").textContent.includes("2") && !stage.textContent.includes("SALE0044"),"purchase isolation");
    await click("sale:DEMO0042");
    await until(()=>$(".item-params")?.textContent.includes("GameFox_7"),"purchase character");
    expect(dialog.textContent.includes("Northwind") && dialog.textContent.includes("Продавец") &&
      dialog.textContent.includes("EU West") && dialog.textContent.includes("Robux") &&
      dialog.textContent.includes("400") && !dialog.textContent.includes("NOT_FOR_DISPLAY"),"public purchase fields");
    await click("close");
    await click("purchases-more");
    await until(()=>document.querySelectorAll(".sale").length===3, "purchase pagination");
    input("query","sapphire");
    expect($(".sale").textContent.includes("Sapphire") && document.querySelectorAll(".sale").length === 1,"search vendor");
    await click("clear-search");
    await click("origin:funpay");
    expect(firstSale()==="sale:SALE0044","sales restored after purchases");
    await go("home");
    expect(firstSale() === "sale:SALE0000", "home stays chronological");
    await click("start");
    await commit();
    for (let n = 0; n < 60 && !m.live; n++) {
      run("read");
      await settle();
    }
    expect(m.live && m.status === "active", "live connection");
    await go("settings");
    await click("connection:login");
    expect(m.login && !m.startBot,"tray login without auto bot");
    await click("connection:startBot");
    expect(m.login && m.startBot,"autostart bot toggle");
    await click("connection:login");
    await click("connection:startBot");
    expect(!m.login && !m.startBot,"startup opt out");
    for(const service of ["shop","telegram"]){
      await click("connection:"+service);
      const addr="socks5://dummy:dummy-pw@192.0.2.1:1080";
      input("route-address","invalid");
      await click("connection:probe-"+service);
      await until(()=>$("#route-result")?.classList.contains("warn"),"bad proxy");
      input("route-address",addr);
      await click("connection:probe-"+service);
      await until(()=>$("#route-result")?.classList.contains("good"),"test proxy");
      await commit();
      expect(!dialog.open && m.network[service+"Active"] && m.network[service]==="socks5://192.0.2.1:1080" &&
             !JSON.stringify(m).includes("dummy-pw") && !stage.textContent.includes("dummy-pw"),"redacted proxy "+service);
      await click("connection:test-"+service);
      await until(()=>document.querySelector('[data-service="'+service+'"] .good'),"active proxy test");
      await click("connection:"+service);
      await choose("route","direct");
      await commit();
      expect(!dialog.open && !m.network[service+"Active"] && m.live,"proxy disconnected "+service);
    }

    await go("catalog");
    await until(()=>document.querySelectorAll("#lots-table .sale").length===38,"listing catalogue");
    input("lots-search","Лот 32");
    expect(document.querySelectorAll("#lots-table .sale").length===1,"listing search");
    input("lots-search","");
    await choose("lots-cat","Roblox");
    expect(document.querySelectorAll("#lots-table .sale").length===19,"listing category");
    await choose("lots-order","max");
    expect($("#lots-table .sale").dataset.act==="listing:137","listing price sort");
    await go("flags");
    await click("template:Greetings");
    input("template-text","Добрый день! <b>Тест</b>");
    await commit();
    expect(m.templates.greetingsText==="Добрый день! <b>Тест</b>" && m.live,"live greeting");
    await click("template:ReviewReply");
    input("template-text","Спасибо за пятёрку");
    await choose("template-rating","4");
    input("template-text","Спасибо за четыре");
    await choose("template-rating","5");
    expect($("#template-text").value==="Спасибо за пятёрку","review drafts");
    await commit();
    expect(m.templates.star4ReplyText==="Спасибо за четыре" && m.templates.star5ReplyText==="Спасибо за пятёрку","live review replies");
    await go("stock");
    expect(
      !stage.innerText.includes("остановите") &&
        !$('[data-act="stock"]').hasAttribute("aria-disabled"),
      "no edit lock",
    );
    await click("stock");
    await commit();
    expect(
      dialog.open &&
        $("#name").getAttribute("aria-invalid") === "true" &&
        $(".err").textContent,
      "custom validation",
    );
    input("name", "../bad");
    input("text", "X");
    await commit();
    expect(
      dialog.open && $(".err").textContent === error("filename"),
      "invalid path",
    );
    input("name", "Резерв");
    input("text", "one\none");
    await commit();
    expect(
      dialog.open && $(".err").textContent === error("duplicate"),
      "duplicate stock",
    );
    input("text", "one\ntwo");
    await commit();
    expect(m.stock[0].count === 2, "double submit");
    await click("stock:0");
    input("text", "one");
    await commit();
    expect(
      dialog.open && $(".err").textContent === error("duplicate"),
      "duplicate in live stock",
    );
    input("text", "three");
    await commit();
    expect(m.stock[0].count === 3, "append");
    checkRows("single stock row");
    const fileRow = $('[data-act="stock:0"]');
    fileRow.focus();
    expect(document.activeElement === fileRow, "keyboard row focus");
    expect(
      !affectsPage(m, { ...m, logs: [] }) &&
        affectsPage(m, { ...m, stock: [] }),
      "stock only changes for its own data",
    );
    await click("stock:0");
    await click("close");
    expect(document.activeElement === fileRow, "dialog restores stock focus");
    input("query", "рез");
    $("#query").focus();
    $("#query").setSelectionRange(1, 3);
    const stockQuery = $("#query");
    run("read", { silent: true });
    await settle();
    expect(
      stockQuery === $("#query") &&
        stockQuery.selectionStart === 1 &&
        stockQuery.selectionEnd === 3,
      "silent read retains selection",
    );
    arrow(stockQuery, "Escape");
    expect(stockQuery.value === "" && !fileRow.hidden, "escape clears search");
    for (const [name, text] of [
      ["Ящик 10", "test10"],
      ["Ящик 2", "test2a\ntest2b"],
    ]) {
      await click("stock");
      input("name", name);
      input("text", text);
      await commit();
    }
    const firstLocal = () => $("#results .entry:not([hidden])");
    expect(
      $("#results").innerText.indexOf("Ящик 2") <
        $("#results").innerText.indexOf("Ящик 10"),
      "natural file sorting",
    );
    await choose("sort", "most", true);
    expect(firstLocal().dataset.row === "Резерв.txt", "largest stock");
    await choose("sort", "fewest");
    expect(firstLocal().dataset.row === "Ящик 10.txt", "lowest stock");
    await click(firstLocal().dataset.act);
    expect($("#name").value === "Ящик 10.txt", "stock edit target after sort");
    await click("close");
    await go("delivery");
    await click("delivery");
    input("name", "Тест");
    const fileButton = $("#file-toggle");
    fileButton.click();
    arrow(fileButton, "End");
    arrow(fileButton, "Escape");
    expect(
      dialog.open && !choices.active() && $("#file").value === "",
      "escape preserves dialog",
    );
    await choose("file", "Резерв.txt");
    input("text", "text");
    await commit();
    expect(
      dialog.open && $(".err").textContent === error("product"),
      "delivery validation",
    );
    input("text", "Привет\n$product");
    expect($("#preview").innerText.includes("пример"), "preview");
    await commit();
    expect(m.delivery[0].file === "Резерв.txt", "delivery file");
    await click("delivery:0");
    $("#enabled").click();
    await commit();
    expect(!m.delivery[0].enabled, "delivery edit");
    await click("delivery");
    input("name", "Лот");
    input("text", "Другое сообщение");
    await commit();
    await choose("sort", "enabled");
    expect(firstLocal().dataset.row === "Лот", "active delivery first");
    input("query", "привет");
    expect(firstLocal().dataset.row === "Тест", "delivery search after sort");
    await click(firstLocal().dataset.act);
    expect(
      $("#name").value === "Тест" && $("#file").value === "Резерв.txt",
      "sorted delivery target",
    );
    await click("close");
    await click("clear-search");
    await choose("sort", "file", true);
    expect(firstLocal().dataset.row === "Тест", "inventory before text");
    await go("reply");
    await click("reply");
    input("name", "!HELP");
    input("text", "Здравствуйте\nТест");
    await commit();
    expect(
      m.replies[0].name === "!help" && m.replies[0].text.includes("\n"),
      "reply",
    );
    await click("reply:0");
    input("text", "Спасибо");
    await commit();
    expect(m.replies[0].text === "Спасибо", "reply edit");
    await click("reply");
    input("name", "!aaa");
    input("text", "Проверка");
    $("#enabled").click();
    await commit();
    await choose("sort", "disabled");
    expect(firstLocal().dataset.row === "!aaa", "disabled first");
    input("query", "спасибо");
    expect(
      firstLocal().dataset.row === "!help",
      "find reply by body after sort",
    );
    await click(firstLocal().dataset.act);
    expect($("#name").value === "!help", "correct reply editor");
    await click("close");
    await go("flags");
    const autoReply = $('[data-act="flag:autoResponse"]');
    const cardStyle = getComputedStyle(autoReply.closest(".panel"));
    expect(
      ["Top", "Bottom", "Left", "Right"].every(
        (edge) => parseFloat(cardStyle["border" + edge + "Width"]) === 0,
      ) && cardStyle.boxShadow === "none",
      "automation panel has no frame",
    );
    autoReply.focus({ preventScroll: true });
    expect(document.activeElement === autoReply, "automation focus");
    checkRows("focused automation switches");
    for (const id in m.flags) {
      await click("flag:" + id);
      expect(m.flags[id], "toggle " + id);
    }
    expect($("#toast").textContent === "Применено", "acknowledgment");
    run("read", { silent: true });
    await click("flag:autoRaise");
    expect(!m.flags.autoRaise, "toggle during background refresh");
    await click("flag:autoRaise");
    expect(m.flags.autoRaise, "enable live flag again");
    await go("plugins");
    await choose("sort", "disabled");
    const plugins = [
      { uid: "a", enabled: true },
      { uid: "", enabled: false },
      { uid: "b", enabled: false },
    ];
    expect(
      ordering.indices("plugins", plugins).join() === "2,0,1",
      "disabled first, unavailable last",
    );
    await click("plugins:0");
    expect(!m.plugins[0].enabled, "plugin disabled");
    await click("plugins:0");
    expect(m.plugins[0].enabled, "plugin enabled");
    await go("logs");
    expect(m.logs.length === 3 && m.logs[0][2] === "test", "filtered log");
    await choose("sort", "oldest");
    expect(
      $(".day-head").dataset.day === "2025-12-30" &&
        firstLocal().textContent.includes("yesterday"),
      "oldest day and event",
    );
    await choose("sort", "severity", true);
    expect(
      $(".day-head").dataset.day === "2026-01-01" &&
        firstLocal().textContent.includes("problem"),
      "severity within day",
    );
    await choose("filter", "INFO", true);
    expect(
      firstLocal().textContent.includes("test") &&
        $("#matches").textContent === "1 / 3" &&
        document.querySelectorAll(".day-head:not([hidden])").length === 1,
      "level filter",
    );
    input("query", "<b>& 🎁");
    expect(!$("#nomatch").hidden && $(".day-head").hidden, "empty date hidden");
    await click("reset-filter");
    expect(
      $("#query").value === "" &&
        $("#filter").value === "" &&
        !$(".day-head").hidden,
      "reset both filters",
    );
    input("query", "2026-01-01");
    await click("refresh");
    expect(
      !$(".log").hidden && $("#query").value === "2026-01-01",
      "date search and refresh",
    );
    await click("clear-search");
    expect(
      $("#query").value === "" && document.activeElement.id === "query",
      "clear holds focus",
    );
    await go("backups");
    await click("backup");
    await commit();
    expect(m.backup > 0, "backup");
    await click("verify");
    expect($("#toast").textContent.includes("пройдена"), "verify");
    await go("notifications");
    const enabled = (key) =>
      $('[data-act="notice:flip-' + key + '"]').getAttribute("aria-checked") ===
      "true";
    expect(
      enabled("enabled") &&
        enabled("sound") &&
        !enabled("preview") &&
        !enabled("tray"),
      "notification defaults",
    );
    expect(
      enabled("projectLinks") &&
        $(".project-settings .project-open")?.title === "https://t.me/coxerhub_ch" &&
        !$(".project-note"),
      "persistent channel shortcut",
    );
    await click("notice:flip-projectLinks");
    expect(
      !enabled("projectLinks") && enabled("enabled") && enabled("sound"),
      "project reminder toggle independent of Windows",
    );
    await click("notice:flip-projectLinks");
    expect(
      enabled("projectLinks") && m.notify.projectDay === projectToday,
      "toggle keeps the last reminder date",
    );
    await click("notice:flip-refund");
    expect(
      !enabled("refund") &&
        $("#tone-refund-toggle").disabled &&
        enabled("message"),
      "per category mute",
    );
    await choose("tone-paid", "stars", true);
    await choose("tone-review", "silent");
    expect(
      m.notify.paid.tone === "stars" &&
        $('[data-act="notice:play-review"]').disabled,
      "per event silence",
    );
    await click("notice:flip-enabled");
    expect(
      !m.notify.enabled &&
        $("#tone-paid-toggle").disabled &&
        $('[data-act="notice:test"]').disabled,
      "master off",
    );
    await click("notice:flip-enabled");
    expect(
      !m.notify.refund.on && m.notify.paid.tone === "stars",
      "preferences survive global mute",
    );
    await click("notice:flip-sound");
    expect(
      m.notify.enabled &&
        !m.notify.sound &&
        $("#volume").disabled &&
        $("#tone-message-toggle").disabled,
      "silent banners",
    );
    await click("notice:flip-sound");
    await click("notice:flip-preview");
    await click("notice:flip-tray");
    input("volume", "35");
    expect($(".notice-level output").textContent === "35%", "volume feedback");
    $("#volume").dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    expect(
      m.notify.volume === 35 && enabled("tray") && enabled("preview"),
      "volume and tray save",
    );
    const makeFile = (data, name) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([data], name, { type: "audio/wav" }));
      const input = $("#notice-file");
      input.dataset.key = "message";
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const pcm = new Uint8Array(44 + 24000);
    const dv = new DataView(pcm.buffer);
    for (const [offset, label] of [
      [0, "RIFF"],
      [8, "WAVEfmt "],
      [36, "data"],
    ])
      pcm.set(new TextEncoder().encode(label), offset);
    for (const [offset, value] of [
      [4, pcm.length - 8],
      [16, 16],
      [24, 24000],
      [28, 48000],
      [40, pcm.length - 44],
    ])
      dv.setUint32(offset, value, true);
    for (const [offset, value] of [
      [20, 1],
      [22, 1],
      [32, 2],
      [34, 16],
    ])
      dv.setUint16(offset, value, true);
    for (let i = 0; i < 12000; i++)
      dv.setInt16(44 + 2 * i, Math.round(6500 * Math.sin(i * 0.22)), true);
    makeFile(pcm, "Мой сигнал.wav");
    await until(
      () => m.notify.message.tone === "custom",
      "custom audio uploaded",
    );
    expect(
      $("#tone-message-toggle").textContent.includes("Мой сигнал.wav") &&
        !JSON.stringify(m).includes("UklGR"),
      "only file name in UI",
    );
    await click("notice:play-message");
    await click("notice:test");
    await choose("tone-message", "coins");
    await choose("tone-message", "custom", true);
    makeFile("not audio", "invalid.wav");
    await until(
      () => $("#toast").textContent.includes("звуковой файл"),
      "invalid audio rejected",
    );
    expect(
      m.notify.message.file === "Мой сигнал.wav",
      "invalid upload preserves previous file",
    );
    await click("notice:flip-tray");
    inbox.fromBanner({ seller: 91, peer: 12, name: "Northwind • тест" });
    expect(page === "notifications", "hidden chat does not open on its own");
    const route = (data) =>
      window.chrome.webview.dispatchEvent(
        new MessageEvent("message", { data }),
      );
    route({ noticeUnread: 7 });
    expect(
      $('[data-act="page:messages"]').dataset.unread === "7",
      "background unread count",
    );
    route({
      noticeTarget: "messages",
      seller: 92,
      peer: 12,
      name: "Northwind • тест",
    });
    await until(
      () =>
        !$(".peer-profile") &&
        $("#toast").textContent.includes("Диалог недоступен"),
      "banner ignores another shop",
    );
    route({
      noticeTarget: "messages",
      seller: 91,
      peer: 12,
      name: "Northwind • тест",
    });
    await until(
      () =>
        page === "messages" &&
        $(".peer-profile")?.textContent.includes("Northwind"),
      "banner opens correct conversation",
    );
    route({ noticeTarget: "orders", seller: 91, order: "SALE0003" });
    await until(
      () => dialog.open && dialog.textContent.includes("SALE0003"),
      "banner opens order",
    );
    await click("close");
    await go("settings");
    route({connectionIssues:["telegram","shopProxy","funpay"]});
    expect($(".connection-warning")?.textContent.includes("токен") &&
        $(".connection-warning").textContent.includes("Прокси") &&
        $(".connection-warning").textContent.includes("вход"),"service specific warnings");
    route({connectionIssues:[]});
    expect(!$(".connection-warning"),"connection recovery");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    expect(
      $(".motion-pref").disabled === reduced,
      "follows system motion preference",
    );
    if (!reduced) {
      await click("motion");
      expect(
        !motion.allowed() &&
          !m.motion &&
          $(".motion-pref").getAttribute("aria-checked") === "false",
        "animations disabled",
      );
      await go("home");
      expect(
        !$(".hero").getAnimations({ subtree: true }).length,
        "no animated home in reduced mode",
      );
      await go("settings");
      await click("motion");
      expect(m.motion && motion.allowed(), "animations enabled");
    }
    const autoSwitch = () =>
      document
        .querySelector('[data-act="update:toggle"]')
        ?.getAttribute("aria-checked");
    expect(
      $("#desktop-updates").textContent.includes("Windows x64") &&
        autoSwitch() === "true",
      "updater visible and enabled",
    );
    await click("update:toggle");
    await until(() => autoSwitch() === "false", "disable automatic updates");
    await click("update:check");
    await until(
      () => $("#desktop-updates").textContent.includes("последняя версия"),
      "manual update check",
    );
    await click("update:toggle");
    await until(() => autoSwitch() === "true", "enable automatic updates");
    await choose("lang", "en");
    expect(
      $("#desktop-updates").textContent.includes("Check for updates"),
      "update language",
    );
    expect(document.documentElement.lang === "en", "english");
    await choose("theme", "light", true);
    expect(document.documentElement.classList.contains("light"), "light");
    for (const key in pages()) {
      await go(key);
      fits(key);
    }
    const spacing = document.createElement("style");
    spacing.textContent =
      "body * {letter-spacing:.12em!important;word-spacing:.16em!important;line-height:1.5!important}p {margin-bottom:2em!important}";
    document.head.append(spacing);
    for (const theme of ["light", "dark"]) {
      if (m.theme !== theme) await click("theme");
      const logo = getComputedStyle($(".brandmark"));
      expect(
        logo.backgroundImage.includes("data:image/png;base64,") &&
          logo.backgroundSize === "contain" &&
          (theme === "light"
            ? logo.filter === "none"
            : logo.filter.includes("invert")),
        "COXERHUB mark " + theme,
      );
      for (const lang of ["ru", "en"]) {
        await go("settings");
        if (m.lang !== lang) await choose("lang", lang);
        for (const key in pages()) {
          await go(key);
          fits(key + " " + lang + " " + theme);
          if (key === "home") checkShopBanner(lang + " " + theme);
          if (key === "notifications") {
            expect(
              m.notify.message.file === "Мой сигнал.wav" &&
                !m.notify.refund.on &&
                m.notify.volume === 35 &&
                m.notify.projectLinks &&
                m.notify.projectDay === projectToday &&
                !m.notify.tray,
              "persist sound and mutes",
            );
            for (const rule of document.querySelectorAll(".notice-rule"))
              expect(
                rule.scrollWidth <= rule.clientWidth + 1,
                "event width " + rule.dataset.kind,
              );
          }
          if (key === "messages") {
            chatGeometry();
            await card(
              ".peer-profile",
              ".profile-hero",
              "profile " + lang + " " + theme,
            );
            await card(
              '[data-jump="DEMO0042"]',
              ".deal-hero",
              "dialog " + lang + " " + theme,
            );
            expect(
              $(".card-status").textContent === t("Завершён", "Closed"),
              "localized status",
            );
            await click("close");
          }
          checkRows(key + " " + lang + " " + theme);
          expect(
            !stage.innerText.includes("undefined") &&
              !stage.innerText.includes("[object Object]"),
            "text " + key,
          );
        }
      }
    }
    spacing.remove();
    await go("home");
    await click("theme");
    await click("theme");
    expect(m.theme === "dark", "dark");
    await click("refresh");
    expect(
      m.stock.find((r) => r.name === "Резерв.txt").count === 3 &&
        m.replies.length === 2,
      "refresh",
    );
    expect(
      Object.keys(m.sorts).length === 8 &&
        m.sorts.sales === "price-desc" &&
        m.sorts.orders === "attention" &&
        m.sorts.stock === "fewest" &&
        m.sorts.logs === "severity",
      "all eight sorts kept after language, refresh and theme",
    );
    expect(m.live && m.status === "active", "still active");
    await click("stop");
    await commit();
    for (let n = 0; n < 60 && m.running; n++) {
      run("read");
      await settle();
    }
    expect(m.status === "stopped", "graceful stop");
    await go("flags");
    await click("flag:autoRaise");
    expect(
      !m.flags.autoRaise && $("#toast").textContent === "Saved",
      "offline save",
    );
    await click("flag:autoRaise");
    expect(m.flags.autoRaise, "offline restore");
    run("stock", {
      name: "pass",
      edit: false,
      text: checks.map((s, i) => i + " " + s).join("\n"),
    });
  } catch (e) {
    if (dialog.open) dialog.close();
    await settle();
    run("stock", {
      name: "fail",
      edit: false,
      text: "After " + checks.at(-1) + " - " + e.message,
    });
  }
})();
