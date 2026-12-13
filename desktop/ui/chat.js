"use strict";
const inbox = (() => {
  let contacts = [],
    selected = 0,
    seller = 0,
    owner = "",
    ownerPhoto = "",
    query = "",
    onlyUnread = false,
    listError = "",
    backgroundUnread = null,
    banner = null,
    started = false,
    loading = false,
    lastCheck = 0,
    examined = 0;
  let filterHistory = "",
    busyMute = false;
  const threads = new Map(),
    waiting = new Map();
  const here = () => page === "messages" && !!$("#mail");
  const current = () => contacts.find((c) => c.id === selected);
  function session(id) {
    if (!threads.has(id))
      threads.set(id, {
        rows: [],
        member: 0,
        draft: "",
        media: null,
        loading: false,
        ready: false,
        sending: false,
        preparing: false,
        more: true,
        err: "",
        warning: "",
        last: "",
      });
    return threads.get(id);
  }
  const action = (act, k, title, cls = "") =>
    `<button type="button" class="${cls}" data-mail="${act}" data-tip="${esc(title)}" aria-label="${esc(title)}">${icon(k)}</button>`;
  const textError = (code) =>
    ({
      authorization: t(
        "FunPay не подтвердил вход. Проверьте подключение магазина.",
        "FunPay did not confirm sign-in. Check your shop connection.",
      ),
      changed: t(
        "Состав диалогов изменился. Обновите список и выберите диалог снова.",
        "Refresh the list and reselect the conversation.",
      ),
      delivery: t(
        "FunPay отклонил сообщение. Проверьте текст и попробуйте позже.",
        "FunPay refused this message. Check the text and retry later.",
      ),
      upload: t(
        "Не удалось добавить изображение. Выберите JPG, PNG или WebP.",
        "Choose a valid JPG, PNG or WebP image.",
      ),
      size: t(
        "Выберите изображение до 10 МБ. После подготовки оно должно занимать до 5 МБ.",
        "Choose an image up to 10 MB. The prepared file must be at most 5 MB.",
      ),
      uncertain: t(
        "Нет подтверждения отправки. Обновите диалог перед повтором.",
        "Delivery unconfirmed. Refresh the conversation before retrying.",
      ),
      duplicate: t("Запрос уже обработан.", "Request already processed."),
      invalid: t("Проверьте текст и вложение.", "Check text and attachment."),
      engine: t(
        "Модуль сообщений недоступен. Проверьте папку Core.",
        "Check the Core folder. Messaging is unavailable.",
      ),
      timeout: t(
        "FunPay не ответил вовремя. Повторите позже.",
        "FunPay timed out. Try again later.",
      ),
    })[code] ||
    t(
      "Нет ответа от FunPay. Проверьте подключение.",
      "Could not reach FunPay. Check your connection.",
    );
  window.chrome.webview.addEventListener("message", ({ data }) => {
    if (
      Number.isSafeInteger(data.noticeUnread) &&
      data.noticeUnread >= 0 &&
      !here()
    ) {
      backgroundUnread = data.noticeUnread;
      stamp();
    }
    const resolve = waiting.get(data.id);
    if (resolve) resolve(data);
  });
  async function request(mode, params = {}) {
    const id = ++seq;
    if (waiting.size >= 6) throw "unavailable";
    const reply = await new Promise((resolve) => {
      const alarm = setTimeout(
        () => {
          waiting.delete(id);
          resolve({ error: mode === "send" ? "uncertain" : "timeout" });
        },
        mode === "send" ? 85000 : 38000,
      );
      waiting.set(id, (result) => {
        clearTimeout(alarm);
        waiting.delete(id);
        resolve(result);
      });
      window.chrome.webview.postMessage({
        id,
        action: "inbox",
        data: { mode, seller, ...params },
      });
    });
    if (!reply.ok) throw reply.error;
    return reply.inbox;
  }
  function portraitURL(raw) {
    if (typeof raw !== "string" || !raw.trim()) return "";
    const src = raw
      .trim()
      .replace(/^https:\/\/funpay\.com(?=["']|\/\/)/i, "")
      .replace(/^["']|["']$/g, "");
    if (!/^(?:https:\/\/|\/)/i.test(src)) return "";
    return imageURL(src);
  }
  function avatar(c, lazy = false) {
    const photo = inbox.portraitURL(c.photo);
    const first = Array.from(c.name || "?")[0].toUpperCase();
    const shade = (c.id || first.codePointAt(0)) % 5;
    return `<span class="portrait color-${shade}" aria-hidden="true">${esc(first)}${photo ? `<img alt="" decoding="async" referrerpolicy="no-referrer" ${lazy ? 'loading="lazy"' : ""} src="${esc(photo)}">` : ""}${c.online ? "<i></i>" : ""}</span>`;
  }
  function participant(self, c = current()) {
    if (self)
      return {
        id: seller,
        name: owner,
        photo: ownerPhoto || sales.ownerPhoto(seller),
      };
    const s = threads.get(c.id);
    return { ...c, photo: c.photo || s?.photo, online: false };
  }
  function layout() {
    if (!m.configured)
      return `<section class="panel">${empty("MessageSquareText", t("Подключите магазин", "Connect your shop"), t("После настройки здесь появятся диалоги FunPay.", "Set up your shop to see FunPay conversations."), btn("setup", "Plus", t("Настроить бота", "Set up bot"), "primary"))}</section>`;
    return `<section class="panel mail" id="mail">
      <section class="people"><div class="people-tools">
      <div class="peer-tools"><label class="find-peer">${icon("Search", 18)}<input type="search" id="peerSearch" maxlength="160" placeholder="${t("Найти диалог", "Find a chat")}" aria-label="${t("Найти диалог", "Find a chat")}" value="${esc(query)}"></label>${ordering.picker()}</div>
      <div class="switches"><button data-mail="all">${t("Все", "All")}</button><button data-mail="unread">${t("Непрочитанные", "Unread")} <span id="unreadCount"></span></button></div></div>
      <div class="people-list" id="people"></div><div class="mail-status" id="connection" role="status"></div></section>
      <section id="conversation" class="conversation"></section></section>`;
  }
  function stamp() {
    const total =
      (!here() ? backgroundUnread : null) ??
      contacts.filter((c) => c.unread).length;
    motion.unread(total);
    const nav = $('[data-act="page:messages"]');
    if (nav && nav.dataset.unread !== String(total)) {
      nav.dataset.unread = String(total);
      nav.querySelector(".counter")?.remove();
      if (total)
        nav.insertAdjacentHTML(
          "beforeend",
          `<span class="counter">${total}</span>`,
        );
    }
    if (!here()) return;
    $("#unreadCount").textContent = total || "";
    for (const k of ["all", "unread"])
      $(`[data-mail="${k}"]`).setAttribute(
        "aria-pressed",
        String((k === "unread") === onlyUnread),
      );
    $("#connection").innerHTML = listError
      ? `<span class="warn">${textError(listError)}</span>${action("retry", "RefreshCw", t("Повторить", "Retry"), "sq")}`
      : `${icon(loading ? "RefreshCw" : "CircleCheck", 15)}<span>${loading ? t("Обновление…", "Refreshing…") : esc(owner || "FunPay")}</span><time>${lastCheck ? new Date(lastCheck).toLocaleTimeString(t("ru", "en-GB"), { hour: "2-digit", minute: "2-digit" }) : ""}</time>`;
  }
  function people() {
    stamp();
    if (!here()) return;
    const list = $("#people"),
      needle = query.trim().toLowerCase();
    const filtered = contacts.filter(
      (c) =>
        (!onlyUnread || c.unread) &&
        [c.name, c.preview].some((x) => x.toLowerCase().includes(needle)),
    );
    const markup =
      ordering
        .sorted("messages", filtered)
        .map((c) => {
          const draft = threads.get(c.id);
          const note =
            draft && (draft.draft || draft.media) && selected !== c.id;
          const preview = note
            ? draft.draft || t("Изображение", "Image")
            : c.preview;
          return `<button type="button" class="peer" data-mail="peer" data-peer="${c.id}" aria-current="${selected === c.id}">
        ${avatar({ ...participant(false, c), online: c.online }, true)}<span class="grow"><span class="peer-name"><strong>${esc(c.name)}</strong>${c.muted ? icon("BellOff", 14) : ""}<time>${esc(c.time)}</time></span>
        <span class="snippet"><span>${note ? `<em>${t("Черновик", "Draft")} · </em>` : ""}${esc(preview)}</span>${c.unread ? `<i aria-label="${t("Новое", "New")}"></i>` : ""}</span></span></button>`;
        })
        .join("") ||
      `<div class="mail-note">${!contacts.length && loading ? t("Загружаем диалоги…", "Loading chats…") : listError && !contacts.length ? t("Не удалось загрузить список", "Unable to load chats") : query ? t("Ничего не найдено", "No matches") : onlyUnread ? t("Всё прочитано", "All caught up") : t("Диалогов пока нет", "No conversations yet")}</div>`;
    if (list._markup === markup) return;
    const focused = document.activeElement?.dataset.peer,
      scroll = list.scrollTop;
    list.innerHTML = markup;
    list._markup = markup;
    list.scrollTop = scroll;
    if (focused)
      list
        .querySelector(`[data-peer="${focused}"]`)
        ?.focus({ preventScroll: true });
  }
  function head() {
    if (!here() || !current() || !$("#peerHead")) return;
    const c = current();
    const tag = `<div class="row grow">${action("list", "ChevronLeft", t("Диалоги", "Chats"), "sq back-list")}<button type="button" class="peer-profile" data-mail="profile" data-key="peer" aria-label="${esc(profileLabel(c.name))}" aria-haspopup="dialog">${avatar({ ...participant(false, c), online: c.online })}<span class="grow"><strong>${esc(c.name)}</strong><small class="${c.online ? "good" : ""}">${c.online ? t("Онлайн", "Online") : t("Диалог FunPay", "FunPay chat")}</small></span>${icon("ChevronRight", 15)}</button></div>
      <button class="notify ${c.muted ? "" : "enabled"}" type="button" data-mail="notify" aria-pressed="${!c.muted}" data-tip="${t("Уведомления этого диалога", "Notifications for this chat")}" aria-label="${t("Оповещения", "Alerts")}">${icon(c.muted ? "BellOff" : "Bell", 17)}<span>${c.muted ? t("Отключены", "Muted") : t("Оповещения", "Alerts")}</span></button>
      ${action("find", "Search", t("Поиск по переписке", "Find in conversation"), "sq")}`;
    if ($("#peerHead")._tag !== tag) {
      $("#peerHead").innerHTML = tag;
      $("#peerHead")._tag = tag;
    }
  }
  let watchTimeline;
  function observeTimeline(el) {
    let atEnd = true;
    const mark = () => {
      atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    };
    el.addEventListener("scroll", mark, { passive: true });
    watchTimeline = new ResizeObserver(() => {
      if (atEnd && el.isConnected && !filterHistory)
        el.scrollTop = el.scrollHeight;
    });
    watchTimeline.observe(el);
    mark();
  }
  function thread() {
    watchTimeline?.disconnect();
    if (!here()) return;
    const c = current(),
      root = $("#conversation");
    $("#mail").classList.toggle("chosen", !!c);
    if (!c) {
      root.innerHTML = empty(
        "MessageSquareText",
        t("Выберите диалог", "Select a conversation"),
        t(
          "Откройте переписку слева, чтобы прочитать сообщения или ответить.",
          "Choose a chat on the left to read messages or reply.",
        ),
      );
      return;
    }
    const state = session(selected);
    root.innerHTML = `<header id="peerHead" class="peer-head"></header>
      <div class="find-history" ${filterHistory ? "" : "hidden"}><input type="search" id="threadSearch" aria-label="${t("Поиск в истории", "Search history")}" placeholder="${t("Поиск в загруженных сообщениях", "Search loaded messages")}" value="${esc(filterHistory)}">${action("find", "X", t("Закрыть", "Close"), "sq")}</div>
      <div class="timeline" id="timeline" tabindex="0" role="log" aria-label="${t("Переписка", "Messages")}"></div>
      <div id="chatWarning" role="status"></div>
      <section class="composer">
        <div id="media"></div>
        <div class="typing">${action("attach", "ImagePlus", t("Прикрепить JPG, PNG или WebP до 10 МБ", "Attach JPG, PNG or WebP up to 10 MB"), "sq attach")}
        <input hidden type="file" id="choose" accept="image/png,image/jpeg,image/webp">
        <textarea id="draft" rows="1" maxlength="3000" spellcheck="true" placeholder="${t("Написать…", "Write a message…")}" aria-label="${t("Сообщение", "Message")}"></textarea>
        ${action("send", "Send", t("Отправить · Enter", "Send · Enter"), "primary send")}</div>
        <div class="compose-hint"><span>${t("Shift + Enter для новой строки", "Shift + Enter for a new line")}</span><small id="limit"></small></div>
      </section>`;
    $("#draft").value = state.draft;
    head();
    historyView("end");
    compose();
    observeTimeline($("#timeline"));
  }
  function rich(str, plain = esc) {
    return str
      .split(/(https:\/\/[^\s<>"']+)/g)
      .map((part, i) => {
        if (!(i % 2)) return plain(part);
        const url = part.replace(/[.,!?;)]+$/g, "");
        try {
          const parsed = new URL(url);
          if (
            parsed.username ||
            parsed.password ||
            !parsed.hostname ||
            parsed.protocol !== "https:"
          )
            return esc(part);
          return `<button class="inline-link" data-mail="link" data-url="${esc(parsed.href)}">${esc(url)}</button>${esc(part.slice(url.length))}`;
        } catch {
          return esc(part);
        }
      })
      .join("");
  }
  function imageURL(src) {
    try {
      const url = new URL(src, "https://funpay.com/");
      if (
        !src ||
        url.protocol !== "https:" ||
        (url.hostname !== "sfunpay.com" &&
          !/(^|\.)(funpay|funpaycdn)\.com$/i.test(url.hostname)) ||
        url.username ||
        url.password ||
        url.port
      )
        return "";
      return url.href;
    } catch {
      return "";
    }
  }
  const profileLabel = (name) => t("Профиль", "Profile") + " · " + name;
  function profileLink(name, self, cls) {
    return `<button type="button" data-mail="profile" data-key="${self ? "self" : "peer"}" class="${cls}" aria-label="${esc(profileLabel(name))}" aria-haspopup="dialog">${esc(name)}</button>`;
  }
  function noticeText(r) {
    const peer = current().name;
    const escapeRE = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const names = [owner, peer].filter(Boolean).map(escapeRE);
    const order = r.order
      ? `(?:оплатил[аи]?\\s+заказ\\s*|paid\\s+for\\s+(?:the\\s+)?order\\s*)?#${r.order}(?![a-z0-9_])`
      : "";
    const user = names.length
      ? `(?<![\\p{L}\\p{N}_])(?:${names.join("|")})(?![\\p{L}\\p{N}_])`
      : "";
    const parts = [order, user].filter(Boolean);
    if (!parts.length) return rich(r.text);
    const tokens = new RegExp("(" + parts.join("|") + ")", "giu");
    return rich(r.text, (text) =>
      text
        .split(tokens)
        .map((token, i) => {
          if (!(i % 2)) return esc(token);
          if (r.order && token.endsWith("#" + r.order))
            return `<button type="button" data-mail="order" data-key="${r.order}" class="notice-order" aria-label="${t("Открыть заказ", "Open order")} #${r.order}" aria-haspopup="dialog">${esc(token)}</button>`;
          return profileLink(
            token,
            token.toLowerCase() === owner.toLowerCase(),
            "notice-user",
          );
        })
        .join(""),
    );
  }
  function item(r) {
    const label = r.system
      ? t("Уведомление", "Notice")
      : r.auto
        ? t("Автоответ", "Auto-reply")
        : r.badge;
    const photo = imageURL(r.image);
    const clickable = r.system && /^[A-Z0-9]{8}$/.test(r.order || "");
    const known =
      !r.system && (r.mine || r.authorId === session(selected).member);
    const author = known
      ? profileLink(r.name, r.mine, "author-link")
      : `<strong>${esc(r.name)}</strong>`;
    const person = known
      ? participant(r.mine)
      : { id: r.authorId, name: r.name, photo: r.photo };
    const face = r.system
      ? ""
      : known
        ? `<button type="button" class="letter-face" data-mail="profile" data-key="${r.mine ? "self" : "peer"}" aria-label="${esc(profileLabel(r.name))}" aria-haspopup="dialog">${avatar(person, true)}</button>`
        : avatar(person, true);
    const open = clickable ? ` data-mail="order" data-key="${r.order}"` : "";
    return `<article class="letter ${r.system ? "notice" : r.mine ? "mine" : "incoming"}">${face}<div class="letter-content"><header>${author}${label ? `<span>${esc(label)}</span>` : ""}<time>${esc(r.time)}</time></header>
    <div class="letter-body"${open}>${r.system ? icon(clickable ? "Receipt" : "Info", 17) : ""}<div>${r.system ? noticeText(r) : rich(r.text || "")}${photo ? `<button data-mail="zoom" class="photo"><img referrerpolicy="no-referrer" src="${esc(photo)}" alt="${t("Изображение", "Image")}"></button>` : r.image ? rich(r.image) : ""}</div>${clickable ? icon("ChevronRight", 16) : ""}</div></div></article>`;
  }
  let deferredHistory = null;
  document.addEventListener("selectionchange", () => {
    if (!deferredHistory || !getSelection().isCollapsed) return;
    const timeline = deferredHistory;
    deferredHistory = null;
    if (timeline === $("#timeline")) historyView();
  });
  function historyView(place = "keep") {
    if (!here() || !current()) return;
    const state = session(selected),
      el = $("#timeline");
    if (!el) return;
    const selection = getSelection();
    if (
      place === "keep" &&
      !selection.isCollapsed &&
      el.contains(selection.anchorNode)
    ) {
      deferredHistory = el;
      warning();
      return;
    }
    deferredHistory = null;
    const y = el.scrollTop,
      h = el.scrollHeight,
      end = h - y - el.clientHeight < 70;
    const needle = filterHistory.trim().toLowerCase();
    const rows = state.rows.filter(
      (r) => !needle || (r.name + " " + r.text).toLowerCase().includes(needle),
    );
    const earlier =
      state.more && state.rows.length
        ? `<button type="button" data-mail="older" class="lite older">${t("Загрузить предыдущие", "Load earlier")}</button>`
        : "";
    const output =
      earlier +
      (rows.map(item).join("") ||
        `<div class="mail-note">${state.err ? "" : state.loading ? t("Загружаем историю…", "Loading history…") : needle ? t("Совпадений нет", "No matches") : t("Сообщений пока нет", "No messages yet")}</div>`);
    if (el._output !== output) {
      el.innerHTML = output;
      el._output = output;
      el.scrollTop =
        place === "prepend"
          ? y + el.scrollHeight - h
          : place === "start"
            ? 0
            : place === "end" || end
              ? el.scrollHeight
              : y;
      motion.incoming(el, rows, place, end || place === "end", needle);
    }
    const previous = el.querySelector(".older");
    if (previous) previous.disabled = state.loading;
    warning();
  }
  function warning() {
    if (!here() || !current() || !$("#chatWarning")) return;
    const s = session(selected),
      error = s.err || s.warning;
    const el = $("#chatWarning");
    el.hidden = !error;
    el.innerHTML = error
      ? `<span>${esc(error)}</span>${s.err ? action("retry", "RefreshCw", t("Обновить", "Refresh"), "sq") : action("dismiss", "X", t("Закрыть", "Close"), "sq")}`
      : "";
  }

  function updateInput() {
    const input = $("#draft");
    if (!input) return;
    const s = session(selected),
      busy = s.preparing || s.sending;
    input.readOnly = s.sending;
    input.style.height = "auto";
    input.style.height = Math.min(116, input.scrollHeight) + "px";
    $("#limit").textContent = s.sending
      ? t("Отправка…", "Sending…")
      : s.draft.length
        ? s.draft.length + " / 3000"
        : "";
    $('[data-mail="send"]').disabled =
      !s.ready || busy || (!s.draft.trim() && !s.media);
    $('[data-mail="attach"]').disabled = busy;
  }
  function compose() {
    if (!here() || !current() || !$("#media")) return;
    const s = session(selected);
    $("#media").innerHTML = s.preparing
      ? `<small>${t("Подготовка…", "Preparing…")}</small>`
      : s.media
        ? `<div class="row media-row"><button type="button" class="photo" data-mail="zoom"><img src="${s.media.src}" alt="${t("Предпросмотр", "Preview")}"></button><span class="grow"><strong>${esc(s.media.name)}</strong><small>${s.media.width} × ${s.media.height} · ${t("Текст уйдёт отдельно", "Text is sent separately")}</small></span>${action("remove", "X", t("Убрать", "Remove"), "sq")}</div>`
        : "";
    updateInput();
    warning();
  }
  function merge(s, rows) {
    const unique = new Map(s.rows.map((row) => [row.id, row]));
    for (const row of rows) if (row.id > 0) unique.set(row.id, row);
    s.rows = [...unique.values()].sort((a, b) => a.id - b.id);
  }
  async function load(id, before = 0) {
    const s = session(id);
    if (s.loading || s.sending || !id) return;
    const target = contacts.find((c) => c.id === id);
    if (!target) return;
    s.loading = true;
    s.err = "";
    if (id === selected) historyView();
    try {
      const data = await request("history", { peer: id, before });
      if (threads.get(id) !== s) return;
      const n = s.rows.length;
      s.member = data.member;
      for (const row of data.messages) {
        const photo = portraitURL(row.photo);
        if (!photo || row.system) continue;
        if (row.mine && (!before || !ownerPhoto)) ownerPhoto = photo;
        if (row.authorId === s.member && (!before || !s.photo)) s.photo = photo;
      }
      merge(s, data.messages);
      if ((before && s.rows.length === n) || !s.rows.length) s.more = false;
      s.ready = true;
      if (!before) s.last = target.last;
      if (id === selected && here() && !before) {
        const c = current();
        if (c && c.last === target.last) c.unread = false;
        head();
      }
    } catch (code) {
      s.err = textError(code);
    } finally {
      s.loading = false;
      if (id === selected && here()) {
        historyView(before ? "prepend" : "keep");
        updateInput();
        people();
      }
    }
  }
  async function refresh(forced = false) {
    if (loading || !m.configured || dialog.open) return;
    loading = true;
    examined = Date.now();
    listError = "";
    people();
    try {
      const data = await request("contacts");
      if (data.seller !== seller) {
        threads.clear();
        contacts = [];
        selected = 0;
        seller = data.seller;
        ownerPhoto = "";
        filterHistory = "";
        thread();
      }
      const old = new Map(contacts.map((c) => [c.id, c]));
      backgroundUnread = null;
      contacts = data.contacts;
      owner = data.owner;
      lastCheck = Date.now();
      started = true;
      if (
        selected &&
        (!current() || old.get(selected)?.name !== current().name)
      ) {
        threads.delete(selected);
        selected = 0;
        thread();
      }
      if (banner && here() && !dialog.open) {
        const target = banner;
        banner = null;
        if (
          target.seller === seller &&
          contacts.some((c) => c.id === target.peer && c.name === target.name)
        ) {
          select(target.peer);
          return;
        }
        toast(t("Диалог недоступен", "Conversation unavailable"));
      }
      if (here() && current() && (!document.hidden || forced)) {
        head();
        const c = current(),
          s = session(selected);
        if (forced || s.last !== c.last || s.err || !s.ready) load(selected);
        else if (s.ready) c.unread = false;
      }
    } catch (code) {
      listError = code;
    } finally {
      banner = null;
      loading = false;
      people();
    }
  }
  async function send() {
    const c = current();
    if (!here() || !c || dialog.open) return;
    const id = c.id,
      s = session(id);
    if (s.sending || s.preparing || !s.ready || !(s.draft.trim() || s.media))
      return;
    s.sending = true;
    s.warning = "";
    s.err = "";
    compose();
    let success = false;
    try {
      const reply = await request("send", {
        peer: id,
        name: c.name,
        text: s.draft.trim(),
        png: s.media?.src.split(",")[1] || "",
        nonce: Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"),
      });
      if (threads.get(id) !== s) return;
      merge(s, reply.sent);
      if (reply.uploaded) s.media = null;
      if (reply.failure) {
        s.warning =
          (reply.uploaded
            ? t("Изображение отправлено. ", "Image sent. ")
            : "") + textError(reply.failure);
      } else {
        success = true;
        c.preview = s.draft.trim() || t("Изображение", "Image");
        s.draft = "";
        s.media = null;
      }
    } catch (code) {
      s.warning = textError(code);
    } finally {
      s.sending = false;
      if (id === selected && here()) {
        if (success) $("#draft").value = "";
        compose();
        historyView("end");
        $("#draft").focus();
        if (success || s.warning === textError("uncertain")) load(id);
      } else if (!success) toast(c.name + " · " + s.warning);
      people();
    }
  }
  async function attach(file) {
    if (!file || !current()) return;
    const id = selected,
      s = session(id);
    if (s.sending || s.preparing) return;
    s.preparing = true;
    s.warning = "";
    compose();
    let bitmap;
    try {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
        throw "upload";
      if (file.size > 10 * 1024 * 1024) throw "size";
      bitmap = await createImageBitmap(file);
      if (bitmap.width * bitmap.height > 36000000) throw "size";
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas
        .getContext("2d")
        .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL("image/png");
      if (!src.startsWith("data:image/png;base64,") || src.length > 6990528)
        throw "size";
      if (
        [...threads.values()].reduce(
          (sum, v) => sum + (v !== s && v.media ? v.media.src.length : 0),
          src.length,
        ) > 35000000
      )
        throw "memory";
      s.media = {
        name: file.name || t("Изображение", "Image"),
        width: canvas.width,
        height: canvas.height,
        src,
      };
    } catch (code) {
      s.warning =
        code === "memory"
          ? t(
              "Уберите вложения из других черновиков.",
              "Remove attachments in other drafts.",
            )
          : textError(code === "size" ? "size" : "upload");
    } finally {
      bitmap?.close();
      s.preparing = false;
      if (id === selected) compose();
    }
  }
  function fromBanner(target) {
    if (!here() || dialog.open || !m.configured) return;
    banner = target;
    selected = 0;
    onlyUnread = false;
    query = $("#peerSearch").value = "";
    thread();
    refresh(true);
  }
  function select(id) {
    banner = null;
    if (selected === id || !contacts.some((c) => c.id === id)) return;
    selected = id;
    filterHistory = "";
    people();
    thread();
    motion.chat(true);
    load(id);
  }
  async function mute() {
    const c = current();
    if (!c || busyMute) return;
    busyMute = true;
    const value = !c.muted;
    try {
      await request("mute", { peer: c.id, value });
      const peer = contacts.find((x) => x.id === c.id);
      if (peer) peer.muted = value;
      people();
      head();
      toast(
        value
          ? t("Уведомления диалога отключены", "Panel alerts muted")
          : t("Оповещения в панели включены", "Panel alerts enabled"),
      );
    } catch (code) {
      toast(textError(code));
    } finally {
      busyMute = false;
    }
  }
  document.addEventListener("click", (e) => {
    const button = e.target.closest("[data-mail]");
    if (!button || !here() || dialog.open || e.detail > 1) return;
    const command = button.dataset.mail;
    if (command === "peer") return select(Number(button.dataset.peer));
    if (command === "retry") return refresh(true);
    if (command === "all" || command === "unread") {
      onlyUnread = command === "unread";
      people();
      return;
    }
    if (command === "list") {
      selected = 0;
      filterHistory = "";
      thread();
      people();
      motion.chat(false);
      return;
    }
    if (!current()) return;
    const s = session(selected);
    if (command === "order" || command === "profile") {
      const selection = getSelection();
      if (
        !selection.isCollapsed &&
        button.closest(".letter-body")?.contains(selection.anchorNode)
      )
        return;
      const c = current(),
        account = seller;
      return showChatCard(button.dataset.key, {
        c,
        s,
        owner,
        seller,
        request,
        avatar,
        participant,
        remember: (self, photo) => {
          const src = portraitURL(photo);
          if (!src) return;
          if (self) ownerPhoto = src;
          else s.photo = src;
          head();
          people();
          historyView();
        },
        textError,
        valid: () =>
          here() &&
          selected === c.id &&
          seller === account &&
          threads.get(c.id) === s,
      });
    }
    if (command === "notify") return mute();
    if (command === "find") {
      const bar = $(".find-history");
      bar.hidden = !bar.hidden;
      if (!bar.hidden) $("#threadSearch").focus();
      else {
        filterHistory = "";
        $("#threadSearch").value = "";
        historyView("end");
        $('#peerHead [data-mail="find"]').focus({ preventScroll: true });
      }
    }
    if (command === "older") return load(selected, s.rows[0]?.id);
    if (command === "attach") $("#choose").click();
    if (command === "remove" && !s.sending) {
      s.media = null;
      s.warning = "";
      compose();
    }
    if (command === "dismiss") {
      s.warning = "";
      warning();
    }
    if (command === "send") return send();
    if (command === "zoom") {
      const pic = button.querySelector("img");
      dialog.className = "viewer";
      sheet(
        t("Изображение", "Image"),
        `<img class="large-preview" src="${esc(pic.src)}" alt="${t("Изображение недоступно", "Image unavailable")}">`,
      );
    }
    if (command === "link") {
      const url = button.dataset.url;
      sheet(
        t("Открыть ссылку в браузере?", "Open link in browser?"),
        `<p>${esc(url)}</p>`,
        t("Открыть", "Open"),
        async () => {
          dialog.close();
          try {
            await request("link", { url });
          } catch {
            toast(t("Ссылка недоступна", "Could not open link"));
          }
        },
      );
    }
  });
  document.addEventListener("input", (e) => {
    if (!here()) return;
    if (e.target.id === "peerSearch") {
      query = e.target.value;
      people();
    }
    if (e.target.id === "threadSearch") {
      filterHistory = e.target.value;
      historyView("start");
    }
    if (e.target.id === "draft") {
      session(selected).draft = e.target.value;
      updateInput();
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "choose") {
      attach(e.target.files[0]);
      e.target.value = "";
    }
  });
  document.addEventListener("keydown", (e) => {
    if (!here() || dialog.open || e.defaultPrevented) return;
    if (
      e.target.id === "draft" &&
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.isComposing
    ) {
      e.preventDefault();
      if (!e.repeat) send();
    }
    if (e.key === "Escape" && e.target.id === "threadSearch")
      $('[data-mail="find"]').click();
    if (
      e.ctrlKey &&
      (e.code === "KeyF" || e.key.toLowerCase() === "f") &&
      !document.body.classList.contains("menu")
    ) {
      e.preventDefault();
      if (selected) $(".find-history").hidden = false;
      const field = selected ? $("#threadSearch") : $("#peerSearch");
      field?.focus();
      field?.select();
    }
  });
  document.addEventListener("paste", (e) => {
    if (
      here() &&
      selected &&
      !dialog.open &&
      e.target.id === "draft" &&
      e.clipboardData.files.length
    ) {
      e.preventDefault();
      attach(e.clipboardData.files[0]);
    }
  });
  for (const name of ["dragover", "dragleave", "drop"])
    document.addEventListener(name, (e) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      if (!here() || !selected || dialog.open) return;
      const active = e.target.closest("#conversation");
      $(".composer").classList.toggle("drag", name === "dragover" && !!active);
      if (name === "drop" && active) {
        if (e.dataTransfer.files.length !== 1)
          return toast(
            t("Добавляйте по одному изображению", "Attach one image at a time"),
          );
        attach(e.dataTransfer.files[0]);
      }
    });
  setInterval(() => {
    if (
      !started ||
      dialog.open ||
      !m.configured ||
      loading ||
      threads.get(selected)?.sending
    )
      return;
    if (here() && !document.hidden && Date.now() - examined > 9000) refresh();
  }, 1500);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && started && here() && Date.now() - lastCheck > 5000)
      refresh();
  });
  document.addEventListener(
    "error",
    (e) => {
      if (e.target.matches?.(".portrait img")) {
        e.target.remove();
        return;
      }
      if (e.target.matches?.(".letter .photo img")) {
        const el = e.target.closest(".photo");
        el.classList.add("message-failed");
        el.dataset.mail = "link";
        el.dataset.url = e.target.src;
        el.textContent = t(
          "Открыть изображение в браузере",
          "Open image in browser",
        );
      }
    },
    true,
  );
  function mount() {
    watchTimeline?.disconnect();
    watchTimeline = null;
    stamp();
    if (!here()) return;
    people();
    thread();
    if (!lastCheck || Date.now() - lastCheck > 2000) refresh();
  }
  function reorder() {
    people();
    $("#people").scrollTop = 0;
  }
  return {
    mount,
    layout,
    reorder,
    refresh,
    request,
    imageURL,
    avatar,
    portraitURL,
    fromBanner,
  };
})();
