"use strict";
// Which bot played each game (his ask, 2026-12-04: "so we know when we tune the algorithms, which games apply to
// what"). The app version changes with every release, display-only ones too, so the bot gets its own version: the
// app version where that bot code first shipped. Bot code = the files the play worker loads (bot, engines, net,
// endgame, worker.js with the level settings), hashed with line endings normalized.
//   node harness/bot-versions.js     rebuilds harness/bot-versions.json from the git tags plus the working tree
const {execSync} = require("child_process"), crypto = require("crypto"), fs = require("fs"), path = require("path");
const FILES = ["bot.js", "engine.js", "engine-any.js", "waiting.js", "exact.js", "endgame.js", "neteval.js", "net-weights.js", "worker.js"];
const root = path.resolve(__dirname, "..");

function hash(read) {
    const h = crypto.createHash("sha256");
    for (const file of FILES) h.update(file + "\0" + (read(file) ?? "").replace(/\r\n/g, "\n") + "\0");
    return h.digest("hex").slice(0, 16);
}

function botVersion() {
    return fs.readFileSync(path.join(root, "src/js/recorder.js"), "utf8").match(/BOT_VERSION = "([^"]+)"/)[1];
}

function current() {
    return hash(file => fs.readFileSync(path.join(root, "src/js", file), "utf8"));
}

function build() {
    const tags = execSync("git tag", {cwd: root, encoding: "utf8"}).split(/\s+/).filter(t => /^v\d+\.\d+\.\d+$/.test(t))
        .sort((a, b) => a.slice(1).split(".").map(Number).reduce((d, n, i) => d || n - b.slice(1).split(".").map(Number)[i], 0));
    const firstOfHash = {}, apps = {};
    for (const tag of tags) {
        const h = hash(file => {
            try { return execSync(`git show ${tag}:src/js/${file}`, {cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 28}); }
            catch (e) { return null; }
        });
        firstOfHash[h] = firstOfHash[h] || tag.slice(1);
        apps[tag.slice(1)] = firstOfHash[h];
    }
    return {note: "app version -> bot version (the app version where that bot code first shipped)", apps,
        current: {hash: current()}};
}

if (require.main === module) {
    const out = build(), file = path.join(__dirname, "bot-versions.json");
    out.current.version = botVersion();
    const BOT_VERSION = out.current.version;
    fs.writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
    console.log("bot versions:", [...new Set(Object.values(out.apps))].join(" "), "| current", BOT_VERSION, out.current.hash);
}
module.exports = {current, botVersion, FILES};
