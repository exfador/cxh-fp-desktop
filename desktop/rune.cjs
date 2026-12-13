"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const glyphs = require("./ui/rune.json");
const revision = "0da26cdcd73929f4d0749050d38f11f6b8c682ca";
const blobs = {
  "duotone.svg": "d7a35eeb1f940e30b6167942911f7dab69f22d8a",
  "normal.svg": "4cddd55a6fdeee94535980f21791a0828979d1f5",
  "fill.svg": "dbb69e41b22c6a0b272b4f28af485985b896e30b",
  "glass.svg": "9ada7a51a17d96d3a402ec61bfcafaf042129012",
  LICENSE: "1454b6c4e614116c84248f73ae338b174ad7636d",
};
const cache = path.join(__dirname, "../build/rune-catalog");
const origin = `https://raw.githubusercontent.com/Runeicons/runeicons/${revision}/`;
async function read(name) {
  const local = path.join(cache, name);
  let bytes;
  if (process.argv.includes("--download")) {
    const url = origin + (name === "LICENSE" ? name : "public/sprites/" + name);
    const res = await fetch(url);
    if (!res.ok) throw Error(url + " " + res.status);
    bytes = Buffer.from(await res.arrayBuffer());
  } else bytes = fs.readFileSync(local);
  const digest = crypto
    .createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex");
  if (digest !== blobs[name]) throw Error("Source mismatch " + name);
  if (process.argv.includes("--download")) fs.writeFileSync(local, bytes);
  return bytes.toString("utf8");
}

function artwork(style, body) {
  if (style === "glass") {
    return body
      .replace(/<g filter="[^"]+">[\s\S]*?<\/g>/, "")
      .replace(/<defs>[\s\S]*?<\/defs>/, "")
      .replace(
        /fill="url\(#[^"]+--paint1_[^"]+\)"/,
        'fill="currentColor" fill-opacity=".52"',
      )
      .replace(/(fill|stroke)="url\([^)]+\)"/g, '$1="currentColor"');
  }
  const mixed =
    /#A4A5A6/.test(body) && /#DDDDDD|#D9D9D9|stroke="white"/.test(body);
  const shaded = /stroke="(?!none)/.test(body) && /fill="(?!none)/.test(body);
  return body.replace(
    /<mask\b[\s\S]*?<\/mask>|<defs>[\s\S]*?<\/defs>|(fill|stroke)="(#[\da-f]+|white|black)"/gi,
    (whole, prop, color) => {
      if (!prop) return whole;
      let opacity = 1;
      if (style === "fill" && prop === "fill" && color !== "#1C1F21" && shaded)
        opacity = 0.4;
      if (style === "duotone" && mixed) {
        if (prop === "fill" && shaded && color !== "black") opacity = 0.42;
        else if (color === "#A4A5A6") opacity = 0.78;
      }
      return (
        prop +
        '="currentColor"' +
        (opacity === 1 ? "" : ` ${prop}-opacity="${opacity}"`)
      );
    },
  );
}
function output(file, text) {
  const dest = path.join(__dirname, file);
  if (process.argv.includes("--check")) {
    if (fs.readFileSync(dest, "utf8").replace(/\r\n/g, "\n") !== text)
      throw Error("Regenerate " + file);
  } else fs.writeFileSync(dest, text);
}

async function generate() {
  fs.mkdirSync(cache, { recursive: true });
  const catalog = new Map();
  for (const name of Object.keys(blobs)) {
    if (name === "LICENSE") continue;
    const sprite = await read(name);
    for (const [, id, body] of sprite.matchAll(
      /<symbol id="([^"]+)" viewBox="0 0 24 24">([\s\S]*?)<\/symbol>/g,
    ))
      catalog.set(name.slice(0, -4) + "/" + id, body);
  }
  const note = `Rune Icons, copyright 2026 Rune Icons Team. Apache License 2.0.
https://github.com/Runeicons/runeicons/tree/${revision}
CXH FP Desktop uses the original paths with theme colours, adjusted layer opacity,
local symbol IDs and a simplified glass effect for the notification bell.`;
  const license = await read("LICENSE");
  const part = license.indexOf(
    "                                 Apache License\n",
  );
  if (part < 0) throw Error("License header missing");
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" aria-hidden="true" focusable="false" id="rune-sprite" style="position:absolute">`,
  ];
  for (const [key, source] of Object.entries(glyphs)) {
    const raw = catalog.get(source);
    if (!raw || !/^[A-Za-z0-9]+$/.test(key)) throw Error("Missing " + source);
    const body = artwork(source.split("/")[0], raw).replace(/>\s+</g, "><");
    if (
      /<(script|style|image|use|foreignObject)\b|(?:href|on\w+)=|url\((?!#)/i.test(
        body,
      )
    )
      throw Error("Unexpected content " + key);
    lines.push(
      `<symbol id="rune-${key}" data-source="${source}" viewBox="0 0 24 24">${body}</symbol>`,
    );
  }
  const result = lines.join("\n") + "\n</svg>\n";
  const ids = [...result.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  if (new Set(ids).size !== ids.length) throw Error("Duplicate identifier");
  for (const [, ref] of result.matchAll(/url\(#([^)]+)\)/g))
    if (!ids.includes(ref)) throw Error("Missing " + ref);
  output("ui/rune.svg", result);
  output("Rune-LICENSE.txt", note + "\n\n" + license.slice(part));
  console.log(
    Object.keys(glyphs).length +
      " verified icons, " +
      Buffer.byteLength(result) +
      " bytes",
  );
}
generate().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
