"use strict";
/*
* build-site.js: the folder GitHub Pages serves (TODO 9, 2026-12-03: "there should be a way to compare versions").
*
*   node harness/build-site.js [_site]
*
* Copies src/ as the newest version, and each published tag from v0.9.1 on (the new bot) into v/<version>/, so any
* old version can still be played. It writes versions.json (newest first) for the version list in About.
*
* Old copies get two changes. They register no service worker, because every version's service worker deletes all
* caches but its own, so an old one would wipe the newest version's offline copy (their sw.js is also swapped for one
* that removes itself, in case). And each gets a small link back to the newest version. Tags must be fetched (actions/checkout with fetch-depth: 0).
*/
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const out = path.resolve(process.argv[2] || path.join(root, "_site"));
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const semver = v => v.replace(/^v/, "").split(".").map(Number);
const newer = (a, b) => { const x = semver(a), y = semver(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
const FIRST = "v0.9.1";

const SELF_REMOVING_SW = `"use strict";
// An archived version (harness/build-site.js): no offline cache, so it can't delete the newest version's cache.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", () => self.registration.unregister());
`;

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, "src"), out, { recursive: true });

const current = (fs.readFileSync(path.join(root, "src", "js", "recorder.js"), "utf8").match(/APP_VERSION = "([^"]+)"/) || [])[1];
const versions = [{ version: current, path: "./", date: new Date().toISOString().slice(0, 10) }];

const tags = git("tag", "--list", "v*").split("\n").filter(t => /^v\d+\.\d+\.\d+$/.test(t))
    .filter(t => !newer(FIRST, t) && t !== "v" + current)
    .sort((a, b) => (newer(a, b) ? -1 : 1));
for (const tag of tags) {
    const v = tag.slice(1), dir = path.join(out, "v", v);
    for (const f of git("ls-tree", "-r", "--name-only", tag, "src").split("\n")) {
        const dest = path.join(dir, path.relative("src", f));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, execFileSync("git", ["show", tag + ":" + f], { cwd: root, maxBuffer: 64 << 20 }));
    }
    fs.writeFileSync(path.join(dir, "sw.js"), SELF_REMOVING_SW);
    const index = path.join(dir, "index.html");
    const link = `<a href="../../" style="position:fixed;left:8px;bottom:8px;z-index:9999;padding:6px 10px;border-radius:8px;` +
        `background:#222;color:#fff;font:13px sans-serif;text-decoration:none;opacity:.85">v${v} (old) · back to newest</a>`;
    const html = fs.readFileSync(index, "utf8");
    const reg = "navigator.serviceWorker.register('./sw.js')";
    if (!html.includes(reg)) throw new Error(tag + ": service worker registration not found in index.html");
    fs.writeFileSync(index, html.replace(reg, "Promise.reject(new Error('archived version: no service worker'))")
        .replace(/<\/body>/i, link + "\n</body>"));
    versions.push({ version: v, path: "v/" + v + "/", date: git("log", "-1", "--format=%cs", tag) });
}
// What changed in each version (his ask, 2026-12-05: "the numbers themselves are meaningless to me without that"). The
// headlines of each version's changes go in versions.json, and changelog.html shows CHANGELOG.md in full with a link
// to play each version.
const changelog = changelogEntries(fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8"));
for (const v of versions) v.notes = (changelog.get(v.version) || {}).notes || [];
fs.writeFileSync(path.join(out, "changelog.html"), changelogPage(changelog, versions));
fs.writeFileSync(path.join(out, "versions.json"), JSON.stringify(versions, null, 1) + "\n");
console.log("built", out, "with", versions.map(x => x.version).join(", "));

// CHANGELOG.md as {version -> {date, lines, notes}}: notes are the bold headlines of its bullets.
function changelogEntries(text) {
    const map = new Map();
    let cur = null;
    for (const line of text.split(/\r?\n/)) {
        const h = line.match(/^## (\d+\.\d+\.\d+)\s*(?:\(([^)]*)\))?/);
        if (h) { cur = { version: h[1], date: h[2] || "", lines: [], notes: [] }; map.set(h[1], cur); continue; }
        if (!cur) continue;
        cur.lines.push(line);
        const b = line.match(/^- \*\*(.+?)\*\*/);
        if (b) cur.notes.push(b[1].replace(/`/g, ""));
    }
    return map;
}

// A small Markdown subset: bullets (with indented continuation lines), ### headings, paragraphs, **bold**, `code`.
function inline(t) {
    return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
}
function block(lines) {
    const out = [];
    let item = null, para = null, list = false;
    const flush = () => {
        if (item !== null) { out.push("<li>" + inline(item) + "</li>"); item = null; }
        if (para !== null) { out.push("<p>" + inline(para) + "</p>"); para = null; }
    };
    const endList = () => { flush(); if (list) { out.push("</ul>"); list = false; } };
    for (const line of lines) {
        if (!line.trim()) { flush(); continue; }
        const h = line.match(/^#{3,}\s+(.*)/);
        if (h) { endList(); out.push("<h3>" + inline(h[1]) + "</h3>"); continue; }
        const b = line.match(/^[-*] (.*)/);
        if (b) { flush(); if (!list) { out.push("<ul>"); list = true; } item = b[1]; continue; }
        if (item !== null) item += " " + line.trim();
        else if (para !== null) para += " " + line.trim();
        else { if (list) endList(); para = line.trim(); }
    }
    endList();
    return out.join("\n");
}
function changelogPage(map, versions) {
    const played = new Map(versions.map(v => [v.version, v.path]));
    const rows = [...map.values()].map(e => {
        const p = played.get(e.version);
        const play = p === undefined ? "" : p === "./" ? ' <span class="cur">(newest)</span>' : ` <a class="play" href="${p}">play it</a>`;
        return `<section id="v${e.version}"><h2>v${e.version} <span class="date">${inline(e.date)}</span>${play}</h2>\n${block(e.lines)}</section>`;
    });
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Quoridor: what changed in each version</title>
<style>
:root { color-scheme: light dark; --bg: #141517; --fg: #e8e6e1; --muted: #9a978f; --accent: #f0a63a; }
@media (prefers-color-scheme: light) { :root { --bg: #f7f5f0; --fg: #222; --muted: #6b6860; --accent: #b86b00; } }
body { margin: 0; background: var(--bg); color: var(--fg); font: 15px/1.5 system-ui, sans-serif; }
main { max-width: 760px; margin: 0 auto; padding: 16px 18px 48px; }
h1 { font-size: 22px; margin: 8px 0 4px; }
h2 { font-size: 17px; margin: 22px 0 4px; }
h3 { font-size: 15px; margin: 10px 0 2px; }
.date, .cur, .lead { color: var(--muted); font-weight: normal; font-size: 13px; }
a { color: var(--accent); }
a.play { font-size: 13px; font-weight: normal; margin-left: 6px; }
ul { margin: 4px 0; padding-left: 20px; }
li { margin: 4px 0; }
code { font-size: 13px; }
</style></head>
<body><main>
<h1>What changed in each version</h1>
<p class="lead">Newest first. Each change starts with its headline in bold. <a href="./">Back to the game</a></p>
${rows.join("\n")}
</main></body></html>
`;
}
