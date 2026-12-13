"use strict";
const ordering = (() => {
  const names = ["name-asc", "name-desc"];
  const dates = ["recent", "oldest"];
  const rules = ["original", ...names, "enabled", "disabled"];
  const modes = {
    sales: [
      ...dates,
      "price-desc",
      "price-asc",
      "buyer-asc",
      "buyer-desc",
      "active",
    ],
    orders: [...dates, "active", "attention", "id-asc", "id-desc"],
    messages: [...dates, "unread", "online", ...names],
    stock: [...names, "fewest", "most"],
    delivery: [...rules, "file"],
    reply: rules,
    plugins: [...names, "enabled", "disabled"],
    logs: [...dates, "severity"],
  };
  const labels = {
    recent: ["Сначала новые", "Newest first", "Clock"],
    oldest: ["Сначала старые", "Oldest first", "History"],
    original: ["Как в файле", "File order", "FileText"],
    "name-asc": ["По имени А–Я", "Name A–Z", "FileText"],
    "name-desc": ["По имени Я–А", "Name Z–A", "FileText"],
    "buyer-asc": ["Покупатель А–Я", "Buyer A–Z", "Users"],
    "buyer-desc": ["Покупатель Я–А", "Buyer Z–A", "Users"],
    "price-desc": ["Сначала дороже", "Highest price", "Tag"],
    "price-asc": ["Сначала дешевле", "Lowest price", "Tag"],
    "id-asc": ["Номер А–Я", "Order ID A–Z", "Receipt"],
    "id-desc": ["Номер Я–А", "Order ID Z–A", "Receipt"],
    active: ["Сначала в работе", "In progress first", "Activity"],
    attention: ["Требуют проверки", "Needs review first", "TriangleAlert"],
    unread: ["Сначала непрочитанные", "Unread first", "Mail"],
    online: ["Сначала онлайн", "Online first", "CircleDot"],
    fewest: ["Остаток по возрастанию", "Lowest stock", "Package"],
    most: ["Остаток по убыванию", "Highest stock", "Package"],
    enabled: ["Сначала включённые", "Enabled first", "CircleCheck"],
    disabled: ["Сначала выключенные", "Disabled first", "SquareStop"],
    file: ["По файлу склада", "Inventory file", "Package"],
    severity: ["По важности за день", "Severity per day", "TriangleAlert"],
  };
  const section = () => (sales.remote() ? "sales" : page);
  function mode(key, model = m) {
    const saved = model.sorts?.[key];
    return modes[key]?.includes(saved) ? saved : modes[key]?.[0];
  }
  function picker() {
    const key = section(),
      selected = mode(key);
    return `<select id="sort" aria-label="${t("Сортировка", "Sort by")}">
      ${modes[key]
        .map((value) => {
          let [ru, en, glyph] = labels[value];
          if (sales.isBuying() && value.startsWith("buyer-")) {
            ru = ru.replace("Покупатель", "Продавец");
            en = en.replace("Buyer", "Seller");
          }
          return `<option value="${value}" data-icon="${glyph}" ${value === selected ? "selected" : ""}>${t(ru, en)}</option>`;
        })
        .join("")}</select>`;
  }
  const collators = new Map();
  const levels = { CRITICAL: 0, ERROR: 1, WARNING: 2, INFO: 3 };
  const currencies = ["RUB", "USD", "EUR"];
  const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const needsReview = (item) => ["failed", "review"].includes(item.native);
  function comparator(key, value) {
    if (!collators.has(m.lang))
      collators.set(
        m.lang,
        new Intl.Collator(m.lang, { numeric: true, sensitivity: "base" }),
      );
    const natural = collators.get(m.lang).compare;
    const sign = value.endsWith("-desc") ? -1 : 1;
    switch (value) {
      case "recent":
      case "oldest": {
        const dir = value === "recent" ? -1 : 1;
        if (key === "orders") return (a, b) => dir * (a.updated - b.updated);
        if (key === "logs") return (a, b) => dir * compare(a[0], b[0]);
        return null;
      }
      case "name-asc":
      case "name-desc":
        return (a, b) => sign * natural(a.title || a.name, b.title || b.name);
      case "buyer-asc":
      case "buyer-desc":
        return (a, b) => sign * natural(a.buyer, b.buyer);
      case "id-asc":
      case "id-desc":
        return (a, b) => sign * natural(a.id, b.id);
      case "price-asc":
      case "price-desc":
        return (a, b) =>
          a.currency === b.currency
            ? sign * compare(a.cents, b.cents)
            : currencies.indexOf(a.currency) - currencies.indexOf(b.currency) ||
              natural(a.currency, b.currency);
      case "active":
        return (a, b) => (b.status === "PAID") - (a.status === "PAID");
      case "attention":
        return (a, b) => needsReview(b) - needsReview(a);
      case "online":
      case "unread":
        return (a, b) => !!b[value] - !!a[value];
      case "fewest":
        return (a, b) => a.count - b.count || natural(a.name, b.name);
      case "most":
        return (a, b) => b.count - a.count || natural(a.name, b.name);
      case "enabled":
      case "disabled": {
        const on = value === "enabled";
        const rank = (item) =>
          key === "plugins" && !item.uid ? 2 : Number(item.enabled !== on);
        return (a, b) => rank(a) - rank(b);
      }
      case "file":
        return (a, b) =>
          !!b.file - !!a.file || natural(a.file || "", b.file || "");
      case "severity":
        return (a, b) =>
          compare(b[0].slice(0, 10), a[0].slice(0, 10)) ||
          levels[a[1]] - levels[b[1]] ||
          compare(b[0], a[0]);
      default:
        return null;
    }
  }
  function sorted(key, rows) {
    const value = mode(key),
      cmp = comparator(key, value);
    if (cmp) return rows.slice().sort(cmp);
    return value === "oldest" ? rows.slice().reverse() : rows;
  }
  function indices(key, rows) {
    const ids = rows.map((_, i) => i),
      cmp = comparator(key, mode(key));
    if (cmp) ids.sort((a, b) => cmp(rows[a], rows[b]));
    return ids;
  }
  return { section, mode, picker, sorted, indices };
})();
