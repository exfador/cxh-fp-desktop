const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const model = { lang: "ru", sorts: {} };
let page = "";
let buying = false;
const ordering = vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, "../ui/sort.js"), "utf8") + "\nordering",
  {
    m: model,
    get page() {
      return page;
    },
    sales: { remote: () => page === "sales", isBuying: () => buying },
    t: (ru, en) => (model.lang === "ru" ? ru : en),
  },
);
let checks = 0;
function verify(section, rows, expected) {
  page = section;
  const before = rows.slice();
  model.sorts[section] = "unavailable";
  const options = Array.from(
    ordering.picker().matchAll(/<option value="([^"]+)"/g),
    (match) => match[1],
  );
  assert.equal(ordering.mode(section), options[0]);
  assert.deepEqual(options.sort(), Object.keys(expected).sort());
  for (const [mode, indices] of Object.entries(expected)) {
    model.sorts[section] = mode;
    const visible = ["sales", "messages"].includes(section)
      ? ordering.sorted(section, rows)
      : ordering.indices(section, rows).map((i) => rows[i]);
    assert.deepEqual(
      visible,
      indices.map((i) => rows[i]),
      section + " " + mode,
    );
    assert.deepEqual(rows, before, "mutation " + section + " " + mode);
    checks++;
  }
}
for (const lang of ["ru", "en"]) {
  model.lang = lang;
  const names = { "name-asc": [2, 1, 0], "name-desc": [0, 1, 2] };
  const toggles = { enabled: [1, 0, 2], disabled: [0, 2, 1] };
  const rules = [
    { name: "B", file: "", enabled: false, uid: "x" },
    { name: "a10", file: "Lot10.txt", enabled: true, uid: "y" },
    { name: "A2", file: "lot2.txt", enabled: false, uid: "z" },
  ];
  const byRule = { original: [0, 1, 2], ...names, ...toggles };
  verify("reply", rules, byRule);
  verify("delivery", rules, { ...byRule, file: [2, 1, 0] });
  verify(
    "plugins",
    rules.map(({ name, ...r }) => ({ ...r, title: name })),
    { ...names, ...toggles },
  );
  verify(
    "stock",
    rules.map((r, i) => ({ ...r, count: [2, 10, 0][i] })),
    { ...names, fewest: [2, 0, 1], most: [1, 0, 2] },
  );
  verify(
    "messages",
    rules.map((r, i) => ({ ...r, unread: i !== 0, online: i === 2 })),
    {
      ...names,
      recent: [0, 1, 2],
      oldest: [2, 1, 0],
      unread: [1, 2, 0],
      online: [2, 0, 1],
    },
  );
  verify(
    "orders",
    [
      { id: "B", status: "CLOSED", native: "review", updated: 1 },
      { id: "A10", status: "REFUNDED", native: "sent", updated: 3 },
      { id: "A2", status: "PAID", native: "failed", updated: 2 },
    ],
    {
      recent: [1, 2, 0],
      oldest: [0, 2, 1],
      active: [2, 0, 1],
      attention: [0, 2, 1],
      "id-asc": [2, 1, 0],
      "id-desc": [0, 1, 2],
    },
  );
  verify(
    "sales",
    [
      { buyer: "B", currency: "USD", cents: 100n, status: "CLOSED" },
      {
        buyer: "A2",
        currency: "RUB",
        cents: 9007199254740993n,
        status: "PAID",
      },
      {
        buyer: "A10",
        currency: "RUB",
        cents: 9007199254740992n,
        status: "PAID",
      },
      { buyer: "A2", currency: "EUR", cents: 2n, status: "REFUNDED" },
    ],
    {
      recent: [0, 1, 2, 3],
      oldest: [3, 2, 1, 0],
      active: [1, 2, 0, 3],
      "price-asc": [2, 1, 0, 3],
      "price-desc": [1, 2, 0, 3],
      "buyer-asc": [1, 3, 2, 0],
      "buyer-desc": [0, 2, 1, 3],
    },
  );
  buying = true;
  assert.ok(ordering.picker().includes(lang === "ru" ? "Продавец" : "Seller"));
  assert.ok(
    !ordering.picker().includes(lang === "ru" ? "Покупатель" : "Buyer"),
  );
  buying = false;
  verify(
    "logs",
    [
      ["2026-01-03 10:00:00", "INFO"],
      ["2026-01-03 09:59:58", "ERROR"],
      ["2026-01-02 12:00:00", "CRITICAL"],
    ],
    { recent: [0, 1, 2], oldest: [2, 1, 0], severity: [1, 0, 2] },
  );
}
console.log("Passed", checks, "sort cases with RU and EN labels");
