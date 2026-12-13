const choices = (() => {
  let open = null;
  let typed = "",
    lastKey = 0;
  const marker = (select, option) => {
    const value = option.value;
    if (select.id.startsWith("tone-"))
      return icon(
        value === "silent"
          ? "VolumeOff"
          : value === "custom"
            ? "FileText"
            : "Volume2",
        17,
      );
    if (select.id === "sort") return icon(option.dataset.icon, 18);
    if (select.id === "filter" && page === "logs" && value)
      return severity(value, false);
    const key = {
      filter: "ListFilter",
      lang: "Globe",
      file: value ? "Package" : "MessageSquareText",
      theme: value === "dark" ? "Moon" : "Sun",
    }[select.id];
    return key ? icon(key, 18) : "";
  };
  function close() {
    if (!open) return;
    open.list.remove();
    open.toggle.removeAttribute("aria-activedescendant");
    open.toggle.removeAttribute("aria-controls");
    open.toggle.setAttribute("aria-expanded", "false");
    open = null;
    typed = "";
  }
  function position() {
    if (!open) return;
    const { toggle, list } = open;
    const box = toggle.getBoundingClientRect();
    const margin = 10;
    if (!toggle.isConnected || box.bottom < 0 || box.top > innerHeight)
      return close();
    const width = Math.min(
      document.documentElement.clientWidth - 2 * margin,
      Math.max(box.width, toggle.id === "sort-toggle" ? 280 : 240),
    );
    const below = innerHeight - box.bottom - 16;
    const above = box.top - 16;
    const up = below < Math.min(list.scrollHeight, 280) && above > below;
    list.style.width = width + "px";
    list.style.left =
      Math.max(
        margin,
        Math.min(
          toggle.id === "sort-toggle" && !toggle.closest("#mail")
            ? box.right - width
            : box.left,
          document.documentElement.clientWidth - margin - width,
        ),
      ) + "px";
    list.style.maxHeight =
      Math.min(328, Math.max(50, up ? above : below)) + "px";
    list.style.top = up ? "auto" : box.bottom + 6 + "px";
    list.style.bottom = up ? innerHeight - box.top + 6 + "px" : "auto";
    list.classList.toggle("up", up);
  }
  function highlight(index, keyboard = true) {
    if (!open || !open.list.children.length) return;
    const { list, toggle } = open;
    index = Math.max(0, Math.min(index, list.children.length - 1));
    open.index = index;
    const row = list.children[index];
    list.querySelector(".highlight")?.classList.remove("highlight");
    row.classList.add("highlight");
    toggle.setAttribute("aria-activedescendant", row.id);
    if (!keyboard) return;
    const top = row.offsetTop,
      end = top + row.offsetHeight;
    if (top < list.scrollTop + 5) list.scrollTop = top - 5;
    else if (end > list.scrollTop + list.clientHeight - 5)
      list.scrollTop = end - list.clientHeight + 5;
  }
  function commit(index) {
    const { select, toggle } = open;
    close();
    toggle.focus({ preventScroll: true });
    if (select.selectedIndex === index) return;
    select.selectedIndex = index;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function show(select, toggle, label) {
    if (open?.toggle === toggle) return close();
    close();
    if (pending && !pending.silent) return;
    if (pending?.silent) pending = null;
    const list = document.createElement("div");
    list.id = select.id + "-options";
    list.className = "choices";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", label);
    list.innerHTML = Array.from(
      select.options,
      (option, i) =>
        `<div class="choice" role="option" aria-selected="${option.selected}" id="${list.id}-${i}" data-index="${i}">
      ${marker(select, option)}<span class="grow">${esc(option.text)}</span>
      ${option.dataset.count ? `<small>${esc(option.dataset.count)}</small>` : ""}
      <span class="choice-check">${option.selected ? icon("Check", 17) : ""}</span></div>`,
    ).join("");
    open = { select, toggle, list, index: select.selectedIndex };
    toggle.setAttribute("aria-expanded", "true");
    toggle.setAttribute("aria-controls", list.id);
    motion.settleAt(toggle);
    (select.closest("dialog") || document.body).append(list);
    position();
    highlight(select.selectedIndex);
    list.onpointerdown = (event) => {
      if (event.target.closest(".choice")) event.preventDefault();
    };
    list.onpointermove = (event) => {
      if (open?.list !== list) return;
      const row = event.target.closest(".choice");
      if (
        row &&
        event.pointerType === "mouse" &&
        +row.dataset.index !== open.index
      )
        highlight(+row.dataset.index, false);
    };
    list.onclick = (event) => {
      const row = event.target.closest(".choice");
      if (row && open?.list === list) commit(+row.dataset.index);
    };
  }
  function keydown(event, select, toggle, label) {
    const key = event.key;
    if (key === "Tab") {
      close();
      return;
    }
    if (key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (!event.repeat)
        open?.toggle === toggle
          ? commit(open.index)
          : show(select, toggle, label);
      return;
    }
    const jump = {
      ArrowDown: 1,
      ArrowUp: -1,
      Home: -Infinity,
      End: Infinity,
      PageDown: 6,
      PageUp: -6,
    };
    const search =
      key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!Object.hasOwn(jump, key) && !search) return;
    event.preventDefault();
    const wasOpen = open?.toggle === toggle;
    if (!wasOpen) show(select, toggle, label);
    if (!open || open.toggle !== toggle) return;
    if (search) {
      const now = performance.now();
      typed = (now - lastKey > 750 ? "" : typed) + key.toLocaleLowerCase();
      lastKey = now;
      const i = Array.from(select.options).findIndex((opt) =>
        opt.text.toLocaleLowerCase().startsWith(typed),
      );
      if (i !== -1) highlight(i);
    } else if (wasOpen || !key.startsWith("Arrow")) {
      highlight(open.index + jump[key]);
    }
  }
  function sync(select) {
    if (!select) return;
    const toggle = document.getElementById(select.id + "-toggle");
    const option = select.selectedOptions[0];
    if (!toggle || !option) return;
    const sort = select.id === "sort";
    const glyph = sort
      ? `<span class="sort-glyph" aria-hidden="true">${icon("ArrowUpDown", 19)}</span>`
      : marker(select, option);
    toggle.innerHTML =
      glyph +
      `<span class="grow">${esc(option.text)}</span>${icon("ChevronDown", 16)}`;
    toggle.setAttribute(
      "aria-label",
      toggle.dataset.label + " · " + option.text,
    );
    if (sort) toggle.dataset.tip = toggle.getAttribute("aria-label");
    toggle.classList.toggle(
      "filtered",
      sort
        ? select.selectedIndex > 0
        : select.id === "filter" && !!select.value,
    );
  }
  function mount(root) {
    root.querySelectorAll("select:not([hidden])").forEach((select) => {
      const wrapper = select.closest("label");
      const label =
        select.getAttribute("aria-label") ||
        wrapper?.firstChild?.textContent?.trim() ||
        "";
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "picker";
      toggle.id = select.id + "-toggle";
      toggle.dataset.label = label;
      toggle.disabled = select.disabled;
      toggle.setAttribute("role", "combobox");
      toggle.setAttribute("aria-haspopup", "listbox");
      toggle.setAttribute("aria-expanded", "false");
      if (wrapper) wrapper.htmlFor = toggle.id;
      select.hidden = true;
      select.after(toggle);
      sync(select);
      toggle.onclick = () => show(select, toggle, label);
      toggle.onkeydown = (e) => keydown(e, select, toggle, label);
      select.addEventListener("change", () => sync(select));
    });
  }
  const outside = (e) => {
    if (
      open &&
      !open.toggle.contains(e.target) &&
      !open.list.contains(e.target)
    )
      close();
  };
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("focusin", outside, true);
  window.addEventListener("resize", position);
  window.addEventListener("blur", close);
  window.addEventListener(
    "scroll",
    (e) => {
      if (open && e.target !== open.list) close();
    },
    true,
  );
  return { mount, sync, close, active: () => !!open };
})();

(() => {
  let timer, tip, owner;
  function hide() {
    clearTimeout(timer);
    tip?.remove();
    tip = owner = null;
  }
  function show(e) {
    const target = e.target.closest?.("[data-tip]");
    if (
      !target ||
      target === owner ||
      (e.type === "focusin" && !target.matches(":focus-visible"))
    )
      return;
    hide();
    owner = target;
    timer = setTimeout(() => {
      if (!owner?.isConnected || owner.disabled || choices.active())
        return hide();
      if (
        owner.id === "sort-toggle" &&
        owner.querySelector(".grow")?.offsetWidth
      )
        return hide();
      const bounds = owner.getBoundingClientRect();
      if (!bounds.width) return hide();
      tip = document.createElement("div");
      tip.setAttribute("aria-hidden", "true");
      tip.className = "tip";
      tip.textContent = owner.dataset.tip;
      (owner.closest("dialog") || document.body).append(tip);
      const left = Math.max(
        8,
        Math.min(
          bounds.left + (bounds.width - tip.offsetWidth) / 2,
          document.documentElement.clientWidth - tip.offsetWidth - 8,
        ),
      );
      tip.style.left = left + "px";
      tip.style.top =
        (bounds.bottom + tip.offsetHeight + 12 < innerHeight
          ? bounds.bottom + 6
          : bounds.top - tip.offsetHeight - 6) + "px";
    }, 480);
  }
  for (const event of ["pointerover", "focusin"])
    document.addEventListener(event, show);
  for (const event of ["focusout", "pointerout"])
    document.addEventListener(event, (e) => {
      if (owner?.contains(e.target) && !owner.contains(e.relatedTarget)) hide();
    });
  for (const event of [
    "pointerdown",
    "click",
    "keydown",
    "scroll",
    "resize",
    "blur",
  ])
    window.addEventListener(event, hide, true);
})();
