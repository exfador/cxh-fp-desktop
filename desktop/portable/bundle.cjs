const fs = require("node:fs"),
  path = require("node:path");
const out = path.resolve(process.argv[2] || "build/clients/web");
fs.mkdirSync(out, { recursive: true });
const data = (name, encoding = "utf8") =>
  fs.readFileSync(path.join(__dirname, "..", "ui", name), encoding);
const parts = {
  PLATFORM: "../portable/shell.js",
  STYLE: "style.css",
  HEROCSS: "hero.css",
  CHATCSS: "chat.css",
  SALESCSS: "sales.css",
  NOTIFYCSS: "notify.css",
  MOTIONCSS: "motion.css",
  ICONS: "rune.svg",
  CONTROLS: "controls.js",
  SORT: "sort.js",
  MOTIONJS: "motion.js",
  APP: "app.js",
  UPDATES: "update.js",
  CARDS: "cards.js",
  NOTIFYJS: "notify.js",
  NETWORK: "network.js",
  CATALOG: "catalog.js",
  CHATJS: "chat.js",
  SALESJS: "sales.js",
};
let html = data("index.html")
  .replace(/@@([A-Z]+)@@/g, (_, name) => data(parts[name]))
  .replace("@@BRAND@@", data("coxerhub.png", "base64"))
  .replace("@@HERO@@", data("../branding/store-hero.jpg", "base64"))
  .replace(/img-src [^;]+;/, "img-src data:;")
  .replace("</style>", () => {
    const fallback = data("hero.css")
      .replace(/url\("[^"]*@@HERO@@[^"]*"\)/g, "none")
      .replace(/@container/g, "@media")
      .replaceAll("cqw", "vw");
    return (
      data("../portable/device.css") +
      "@supports not (container-type:inline-size){" +
      fallback.replace(
        /background:\s*none\s*28% center \/ cover\s*no-repeat;/g,
        "",
      ) +
      "} </style>"
    );
  })
  .replace("<title>CXH FP Desktop", "<title>COXERHUB");
if (/@@[A-Z]+@@|window\.chrome\.webview|GameFox_7|QA_RESULT/.test(html))
  throw Error("Invalid client build");
new Function(html.split("<script>")[1].split("</script>")[0]);
fs.writeFileSync(path.join(out, "index.html"), html);
for (const name of ["tasks.py", "device.py"])
  fs.copyFileSync(path.join(__dirname, name), path.join(out, name));
fs.copyFileSync(
  path.join(__dirname, "../Rune-LICENSE.txt"),
  path.join(out, "Rune-LICENSE.txt"),
);
console.log("Standalone bundle OK", Buffer.byteLength(html));
