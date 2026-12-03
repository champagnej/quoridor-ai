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
fs.writeFileSync(path.join(out, "versions.json"), JSON.stringify(versions, null, 1) + "\n");
console.log("built", out, "with", versions.map(x => x.version).join(", "));
