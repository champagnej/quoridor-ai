"use strict";
/*
* build-site.js: the folder GitHub Pages serves (TODO 9, 2026-12-03: "there should be a way to compare versions").
*
*   node harness/build-site.js [_site]
*
* Copies src/ as the newest version, and each published tag from v0.9.1 on (the new bot) into v/<version>/, so any
* old version can still be played. It writes versions.json (newest first) for the version list in About.
*
* Old copies get three changes. They never trim saved games: they share the newest version's localStorage, and every
* version before 1.0.15 deleted games past 200 on each save. The build fails if a copy still could. They register no service worker, because every version's service worker deletes all
* caches but its own, so an old one would wipe the newest version's offline copy (their sw.js is also swapped for one
* that removes itself, in case). And each gets a small link back to the newest version. Tags must be fetched (actions/checkout with fetch-depth: 0).
*/
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const semver = v => v.replace(/^v/, "").split(".").map(Number);
const newer = (a, b) => { const x = semver(a), y = semver(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
const FIRST = "v0.9.1";

const SELF_REMOVING_SW = `"use strict";
// An archived version (harness/build-site.js): no offline cache, so it can't delete the newest version's cache.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", () => self.registration.unregister());
`;

if (require.main === module) buildSite(path.resolve(process.argv[2] || path.join(root, "_site")));
module.exports = { changelogEntries, changelogPage, keepSavedGames };

// Removes the old "keep 200 games" trim from an archived file, then throws if anything there could still drop saved
// games. The one deletion allowed is 1.0.15's: games already sent to the server, only when storage is full.
function keepSavedGames(code, name) {
    const out = code.replace(/while \(ids\.length > 200\) delete all\[ids\.shift\(\)\];/g, "/* archived: keeps every saved game */");
    const rest = out.replace(/for \(const id of uploaded\) \{\s*delete all\[id\];\s*if \(write\(\)\) return true;/g, "");
    const trim = rest.match(/\bdelete\s+all\s*\[.*|\bdelete\s+[\w.]+\[[\w.]+\.(?:shift|pop)\(\)\].*|removeItem\(\s*["']quoridorGames["'].*/);
    if (trim) throw new Error(name + ": archived copy can still delete saved games: " + trim[0].trim());
    return out;
}

function buildSite(out) {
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
        for (const f of fs.readdirSync(dir, { recursive: true })) {
            if (!/\.(js|html)$/.test(f)) continue;
            const file = path.join(dir, f), code = fs.readFileSync(file, "utf8"), kept = keepSavedGames(code, tag + " " + f);
            if (kept !== code) fs.writeFileSync(file, kept);
        }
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
    // About uses each version's original headlines. The public changelog also shows full update summaries.
    const changelog = changelogEntries(fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8"));
    for (const v of versions) v.notes = (changelog.get(v.version) || {}).notes || [];
    fs.writeFileSync(path.join(out, "changelog.html"), changelogPage(changelog, versions));
    fs.writeFileSync(path.join(out, "versions.json"), JSON.stringify(versions, null, 1) + "\n");
    console.log("built", out, "with", versions.map(x => x.version).join(", "));
}

// Keep full summary bullets separate from the bold headlines of the original release notes.
function changelogEntries(text) {
    const map = new Map();
    let cur = null;
    let inSummary = false;
    for (const line of text.split(/\r?\n/)) {
        const h = line.match(/^## (\d+\.\d+\.\d+)( to \d+\.\d+\.\d+| and earlier)?(?: \(([^)]*)\))?\s*$/);
        if (h) {
            const [, version, qualifier = "", date = ""] = h;
            cur = { version, title: version + qualifier, date, notes: [], summary: [] };
            map.set(version, cur);
            inSummary = false;
            continue;
        }
        if (!cur) continue;
        if (line.startsWith("### ")) {
            inSummary = line.startsWith("### What ");
            continue;
        }
        if (inSummary) {
            if (line.startsWith("- ")) cur.summary.push(line.slice(2));
            else if (/^ {2}\S/.test(line) && cur.summary.length) cur.summary[cur.summary.length - 1] += " " + line.trim();
        } else {
            const b = line.match(/^- \*\*(.+?)\*\*/);
            if (b) cur.notes.push(b[1].replace(/`/g, "").replace(/[,:;]\s*$/, ""));
        }
    }
    return map;
}

// Escapes a headline and keeps its **bold** and `code`.
function inline(t) {
    return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
}
function changelogPage(map, versions) {
    const played = new Map(versions.map(v => [v.version, v.path]));
    const groups = [{ release: null, patches: [] }];
    for (const entry of [...map.values()].sort((a, b) => newer(a.version, b.version) ? -1 : 1)) {
        const [major, minor, patch] = semver(entry.version);
        if (entry.version === "1.0.0" || (major > 0 && minor > 0 && patch === 0)) {
            groups.push({ release: entry, patches: [] });
        } else {
            groups[groups.length - 1].patches.push(entry);
        }
    }

    const heading = (entry, level) => {
        const p = played.get(entry.version);
        const play = p === undefined ? "" : p === "./" ? ' <span class="cur">(newest)</span>' : ` <a class="play" href="${p}">play it</a>`;
        return `<h${level}>v${entry.title} <span class="date">${inline(entry.date)}</span>${play}</h${level}>`;
    };
    const bullets = notes => notes.length ? `<ul>${notes.map(n => `<li>${inline(n)}</li>`).join("")}</ul>` : "";
    const patchRow = (entry, level) => `<section id="v${entry.version}">${heading(entry, level)}\n${bullets(entry.notes)}</section>`;
    const rows = groups.map(({ release, patches }) => {
        if (!release) {
            const latest = groups[1]?.release;
            if (!latest) return patches.map(entry => patchRow(entry, 2)).join("\n");
            if (!patches.length) return "";
            const version = latest.version.split(".").slice(0, 2).join(".");
            return `<section><h2>Since ${version}</h2>\n${patches.map(entry => patchRow(entry, 3)).join("\n")}\n</section>`;
        }
        const folded = patches.length ? `<details><summary>All ${patches.length} changes in this update</summary>\n` +
            `${patches.map(entry => patchRow(entry, 3)).join("\n")}\n</details>` : "";
        return `<section id="v${release.version}">${heading(release, 2)}\n` +
            `${bullets(release.summary.length ? release.summary : release.notes)}\n${folded}</section>`;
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
details { margin: 8px 0; }
summary { cursor: pointer; color: var(--accent); }
code { font-size: 13px; }
</style></head>
<body><main>
<h1>What changed in each version</h1>
<p class="lead">Newest first. <a href="./">Back to the game</a></p>
${rows.join("\n")}
</main></body></html>
`;
}
