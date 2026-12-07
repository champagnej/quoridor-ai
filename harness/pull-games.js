"use strict";
/*
* Pull the games played on the live site down from Cloudflare (server/, the quoridor-games database) into
* games/remote/<id>--<guest>.json, the same records harness/serve.py saves in games/ for local play.
* Only games changed since the last pull are fetched (games/remote/.last-pull holds that time).
* Needs the Cloudflare login on this computer (the one Dig Deep uses).
*
*   node harness/pull-games.js          new and changed games
*   node harness/pull-games.js --all    every game again
* After a pull it prints one line per player (harness/players.js), by the name in their tester link.
*/
const fs = require("fs");
const path = require("path");
const {execFileSync} = require("child_process");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "games", "remote");
const LAST = path.join(OUT, ".last-pull");
fs.mkdirSync(OUT, {recursive: true});
const since = !process.argv.includes("--all") && fs.existsSync(LAST) ? fs.readFileSync(LAST, "utf8").trim() : "";
if (!/^[\d\-T:.Z]*$/.test(since)) throw new Error("bad " + LAST);

function query(sql) {
    // Through PowerShell: cmd.exe mangles a quoted SQL argument passed to npx.cmd.
    const cmd = `npx.cmd --yes wrangler@4.160.1 d1 execute quoridor-games --remote --json --command "${sql}"`;
    const out = execFileSync("powershell", ["-NoProfile", "-Command", cmd],
        {cwd: path.join(ROOT, "server"), encoding: "utf8", maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "ignore"]});
    return JSON.parse(out.slice(out.indexOf("[")))[0].results;
}

let n = 0, offset = 0, newest = since;  // the server's own times, so this computer's clock never matters
for (;;) {  // pages of 200, so one answer stays small
    const rows = query(`SELECT guest, id, received, body FROM games WHERE received > '${since}' ORDER BY received LIMIT 200 OFFSET ${offset}`);
    for (const r of rows) {
        const g = JSON.parse(r.body);
        g.received = r.received;
        if (r.received > newest) newest = r.received;
        // A player's saved maps come as one record (recorder.js backupMaps): games/maps/<guest>.json, not a game.
        if (g.kind === "maps") {
            fs.mkdirSync(path.join(ROOT, "games", "maps"), {recursive: true});
            fs.writeFileSync(path.join(ROOT, "games", "maps", `${r.guest.slice(0, 8)}.json`), JSON.stringify(g, null, 1));
            continue;
        }
        // Tactics attempt logs come through POST /api/games (recorder.js backupTactics): games/tactics/<guest>.json.
        if (g.kind === "tactics") {
            fs.mkdirSync(path.join(ROOT, "games", "tactics"), {recursive: true});
            const name = r.id === "tactics-backup" ? `${r.guest.slice(0, 8)}.json` : `${r.id}--${r.guest.slice(0, 8)}.json`;
            fs.writeFileSync(path.join(ROOT, "games", "tactics", name), JSON.stringify(g, null, 1));
            continue;
        }
        fs.writeFileSync(path.join(OUT, `${r.id}--${r.guest.slice(0, 8)}.json`), JSON.stringify(g));
        n++;
    }
    if (rows.length < 200) break;
    offset += 200;
}
fs.writeFileSync(LAST, newest);
console.log(`${n} game${n === 1 ? "" : "s"} saved to games/remote/ (changed since ${since || "the start"})`);
// Then who played what, by tester name (harness/players.js).
require("./players.js").report();
