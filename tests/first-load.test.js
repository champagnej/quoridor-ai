"use strict";
// A brand-new visitor gets the classic game (his call, 2026-12-05: "this should be the classic setting when a new
// player first loads the page"): Standard 9x9, 10/10 fences, Even head start, Casual rules, White moving first.
// Bot level starts on Novice (his call, 2026-12-05); theme on Walnut. A returning player keeps their own choices.
// Loads the real page in headless Chrome with an empty profile; the live game server is blocked. Skips without Chrome.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const {spawn} = require("child_process");

const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"]
    .find(p => fs.existsSync(p));
const SRC = path.join(__dirname, "..", "src");
const TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
    ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json"};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function serve() {
    const server = http.createServer((req, res) => {
        const url = decodeURIComponent(req.url.split("?")[0]);
        const file = path.join(SRC, url === "/" ? "index.html" : url);
        if (!file.startsWith(SRC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, {"Content-Type": TYPES[path.extname(file)] || "application/octet-stream"});
        fs.createReadStream(file).pipe(res);
    });
    return new Promise(r => server.listen(0, "127.0.0.1", () => r(server)));  // port 0: any free port
}

async function browser() {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "qfirst-"));
    const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-pipe", "--user-data-dir=" + profile,
        "--no-first-run", "--disable-gpu", "--window-size=1280,800", "about:blank"],
    {stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"]});
    const pending = new Map();
    let next = 1, sessionId, buffer = "";
    chrome.stdio[4].setEncoding("utf8").on("data", chunk => {
        buffer += chunk;
        for (let end; (end = buffer.indexOf("\0")) >= 0;) {
            const m = JSON.parse(buffer.slice(0, end));
            buffer = buffer.slice(end + 1);
            if (!pending.has(m.id)) continue;
            const {resolve, reject, timeout} = pending.get(m.id);
            pending.delete(m.id);
            clearTimeout(timeout);
            if (m.error) reject(new Error(m.error.message));
            else resolve(m.result);
        }
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
        const id = next++;
        const timeout = setTimeout(() => {
            pending.delete(id);
            reject(new Error("Chrome did not respond to " + method));
        }, 5000);
        pending.set(id, {resolve, reject, timeout});
        chrome.stdio[3].write(JSON.stringify({id, method, params, sessionId}) + "\0");
    });
    const evaluate = async expr => {
        const {result, exceptionDetails} = await send("Runtime.evaluate", {expression: expr, awaitPromise: true, returnByValue: true});
        if (exceptionDetails) throw new Error(result.description || exceptionDetails.text);
        return result.value;
    };
    const close = async () => {
        chrome.kill();
        for (let i = 0; i < 20; i++) {
            try { fs.rmSync(profile, {recursive: true, force: true}); break; } catch (e) { await sleep(200); }
        }
    };
    try {
        const {targetInfos} = await send("Target.getTargets");
        const {targetId} = targetInfos.find(t => t.type === "page");
        ({sessionId} = await send("Target.attachToTarget", {targetId, flatten: true}));
        await send("Page.enable");
        await send("Page.addScriptToEvaluateOnNewDocument", {source: `
            window.addEventListener("error", e => { if (e.message) window.pageError = e.error?.stack || e.message; }, true);
        `});
    } catch (e) {
        await close();
        throw e;
    }
    return {send, evaluate, close};
}

async function load(b, url) {
    const {errorText} = await b.send("Page.navigate", {url});
    if (errorText) throw new Error(errorText);
    for (let i = 0; i < 50; i++) {
        if (await b.evaluate(`typeof controller !== "undefined" && !!controller.view?.mapEditor && document.readyState === "complete"`).catch(() => false)) return;
        await sleep(150);
    }
    const details = await b.evaluate(`({url: location.href, status: document.readyState, title: document.title,
        error: window.pageError, scripts: typeof View + "/" + typeof Controller + "/" + typeof labsOn,
        init: (() => { try { return !!controller.view; } catch (e) { return String(e); } })()})`)
        .catch(e => e.message);
    throw new Error("The page did not load: " + JSON.stringify(details));
}

const STATE = `(() => {
    const v = controller.view, m = v.mapEditor, $ = id => document.getElementById(id);
    return {
        map: m.map, choice: m.choice, standard: m.modes.standard, fences: v.fences, headStart: v.headStart,
        competitive: v.competitive, rulesAt: v.rulesTrack.at, mapAt: m.slider.at, level: v.levelIds[v.levelTrack.at],
        shown: [$("ng_size_w").value, $("ng_size_h").value, $("ng_fences_w").value, $("ng_fences_b").value, $("ng_head_value").textContent],
        whiteFirst: getComputedStyle($("play_first")).backgroundColor === getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()
            || getComputedStyle($("play_first")).backgroundColor !== getComputedStyle($("play_second")).backgroundColor,
        undoShown: !document.body.classList.contains("competitive"),
        theme: document.documentElement.dataset.theme, look: v.customize.label(),
    };
})()`;

test("Labs shows saved ratings and updates them on a standard game's result", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        const base = `http://127.0.0.1:${server.address().port}/`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        await b.send("Emulation.setDeviceMetricsOverride", {width: 393, height: 700, deviceScaleFactor: 1, mobile: true});
        await load(b, base + "?labs=0");
        assert.equal(await b.evaluate("document.getElementById('player_rating').hidden"), true);
        await b.evaluate(`
            localStorage.setItem('quoridorShareGames', '0');
            localStorage.setItem('quoridorName', 'Tester');
            localStorage.setItem('quoridorGames', JSON.stringify({older: {id: 'older', level: '7500',
                started: '2026-12-05T00:00:00.000Z', humanFirst: true, result: 'human', moves: []}}));
        `);
        await load(b, base + "?labs=1");
        for (let i = 0; i < 50 && !await b.evaluate("!!controller.view.ratingCalibration"); i++) await sleep(100);
        const label = "document.getElementById('player_rating')";
        const delta = "document.getElementById('player_rating_change')";
        const initial = await b.evaluate(label + ".textContent");
        assert.match(initial, /^\d+\?$/);
        assert.ok(parseInt(initial) > 1200, "saved Average win counts");
        assert.equal(await b.evaluate("document.querySelector('.player_panel.bottom .player_name').textContent"), "Tester");
        await b.evaluate("controller.view.selectLevel('average_level'); controller.view.startNewGame(true, 7500); controller.resign()");
        const loss = await b.evaluate(`[${label}.textContent, ${delta}.textContent, ${delta}.hidden]`);
        assert.ok(parseInt(loss[0]) < parseInt(initial));
        assert.equal(Number(loss[1]), parseInt(loss[0]) - parseInt(initial));
        assert.equal(loss[2], false);
        await b.evaluate("controller.view.startNewGame(true, 7500); controller.abort()");
        assert.equal(await b.evaluate(label + ".textContent"), loss[0], "aborting leaves the rating alone");

        // Finding 3: on a 393px phone, the bottom strip keeps the player name readable beside rating, win chance, and fences.
        await b.evaluate(`
            controller.view.startNewGame(true, 7500);
            const wc = document.getElementById('win_chance');
            wc.textContent = '10 moves ahead · 54%';
            wc.classList.remove('hidden');
        `);
        const strip = await b.evaluate(`(() => {
            const panel = document.querySelector('.player_panel.bottom');
            const name = panel.querySelector('.player_name');
            const rating = document.getElementById('player_rating');
            const win = document.getElementById('win_chance');
            const mainRow = document.querySelector('.controls .main_row');
            const rail = document.querySelector('.rail');
            return {
                panel: {right: panel.getBoundingClientRect().right, scrollW: panel.scrollWidth, clientW: panel.clientWidth},
                name: {w: name.getBoundingClientRect().width, scrollW: name.scrollWidth, clientW: name.clientWidth},
                ratingW: rating.getBoundingClientRect().width,
                winW: win.getBoundingClientRect().width,
                mainBottom: mainRow.getBoundingClientRect().bottom,
                railTop: rail.getBoundingClientRect().top,
            };
        })()`);
        assert.ok(strip.name.w >= 30 && strip.name.clientW >= strip.name.scrollW, "player name stays readable on 393px phone: " + JSON.stringify(strip));
        assert.ok(strip.ratingW > 0 && strip.winW > 0, "rating and win chance stay visible: " + JSON.stringify(strip));
        assert.ok(strip.panel.scrollW <= strip.panel.clientW + 1 && strip.panel.right <= 393, "bottom strip fits in viewport: " + JSON.stringify(strip));
        assert.ok(strip.mainBottom <= strip.railTop + 1, "controls stay above bottom rail: " + JSON.stringify(strip));

        // Finding 2: Tactics hides #player_rating from its very first render until closed.
        const tacticsHidden = await b.evaluate(`(async () => {
            const seen = [];
            const orig = controller.view.renderBoard.bind(controller.view);
            controller.view.renderBoard = () => {
                orig();
                seen.push(document.getElementById('player_rating').hidden);
            };
            try {
                await controller.view.tactics.open();
                const afterOpen = document.getElementById('player_rating').hidden;
                controller.view.renderBoard = orig;
                controller.view.tactics.close();
                const afterClose = document.getElementById('player_rating').hidden;
                return {seen, afterOpen, afterClose};
            } finally {
                controller.view.renderBoard = orig;
            }
        })()`);
        assert.ok(tacticsHidden.seen.length >= 2 && tacticsHidden.seen.every(Boolean),
            "player rating stays hidden on every Tactics render including the first: " + JSON.stringify(tacticsHidden));
        assert.equal(tacticsHidden.afterOpen, true, "player rating hidden while puzzle is shown");
        assert.equal(tacticsHidden.afterClose, false, "player rating returns after closing Tactics");

        await load(b, base);
        for (let i = 0; i < 50 && !await b.evaluate("!!controller.view.ratingCalibration"); i++) await sleep(100);
        assert.equal(await b.evaluate(label + ".textContent"), loss[0], "flag and rated history survive a reload");
        await load(b, base + "?labs=0");
        assert.equal(await b.evaluate(label + ".hidden"), true);
    } finally {
        if (b) await b.close();
        await new Promise(resolve => server.close(resolve));
    }
});

test("a first visit starts on the classic game, and a returning player keeps their choices", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        const base = `http://127.0.0.1:${server.address().port}/`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        await load(b, base);
        assert.equal(await b.evaluate("localStorage.getItem('quoridorRules') ?? localStorage.getItem('quoridorColorFences')"), null,
            "a fresh profile has no saved choices");
        const first = await b.evaluate(STATE);
        assert.equal(first.map, null, "Standard 9x9 is the classic board");
        assert.equal(first.choice, null);
        assert.equal(first.mapAt, 0);
        assert.deepEqual(first.standard, {w: 9, h: 9});
        assert.deepEqual(first.fences, {human: 10, bot: 10});
        assert.equal(first.headStart, 0);
        assert.deepEqual(first.shown, ["9", "9", "10", "10", "Even"]);
        assert.equal(first.competitive, false, "Casual");
        assert.equal(first.rulesAt, 0);
        assert.equal(first.level, "novice_level", "a new player starts on Novice (his call, 2026-12-05)");
        assert.ok(first.undoShown);
        assert.ok(first.whiteFirst, "White, moving first, is the main button");
        assert.equal(first.theme, "black");
        assert.equal(first.look, "Walnut", "a new player starts on Walnut");
        assert.equal(await b.evaluate(`controller.view.customize.presetTrack.buttons.map(b => b.textContent).join()`),
            "Walnut,Maple,Card table,Night,Paper");
        // Reset to default goes back to Walnut from any other look.
        assert.equal(await b.evaluate(`(() => { const c = controller.view.customize; c.applyPreset(Customize.PRESETS.find(p => p.key === "paper"));
            document.getElementById("look_reset").click(); return c.label() + "," + document.documentElement.dataset.theme; })()`), "Walnut,black");

        // A returning player's own choices stay.
        await b.evaluate(`localStorage.setItem("quoridorRules", "competitive"); localStorage.setItem("quoridorColorFences", "6,8");
            localStorage.setItem("quoridorColorHeadStart", "-2"); localStorage.setItem("quoridorLevel", "good_level"); localStorage.setItem("quoridorTheme", "light");
            localStorage.setItem("quoridorLook", JSON.stringify(${JSON.stringify({pieceStyle: "outlined", board: "paper", pieces: "ink", goals: "cream", fences: "terracotta"})})); localStorage.setItem("quoridorMaps", JSON.stringify({saved: [], choice: "mode-center", modes: {center: {w: 11, h: 11}}})); true`);
        await load(b, base + "?again");
        const back = await b.evaluate(STATE);
        assert.equal(back.choice, "mode-center");
        assert.deepEqual(back.fences, {human: 6, bot: 8});
        assert.equal(back.headStart, -2);
        assert.equal(back.competitive, true);
        assert.equal(back.level, "good_level", "a saved level still wins");
        assert.deepEqual(back.shown, ["11", "11", "6", "8", "Black +2"]);
        assert.equal(back.look, "Paper", "a returning player keeps their theme");
    } finally {
        if (b) await b.close();
        server.close();
    }
});

test("Labs local modes work on a phone and two-player Analysis shows win chances", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        const base = `http://127.0.0.1:${server.address().port}/`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        await b.send("Emulation.setDeviceMetricsOverride", {width: 393, height: 700, deviceScaleFactor: 1, mobile: true});
        await b.send("Emulation.setTouchEmulationEnabled", {enabled: true});
        await load(b, base + "?labs=1");
        await b.evaluate('document.getElementById("welcome_close").click()');
        const click = id => b.evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
        const pick = i => b.evaluate(`controller.view.modeTrack.buttons[${i}].click()`);
        const tap = async (row, col) => {
            const {x, y} = await b.evaluate(`(() => {
                const r = document.getElementById("board_table").rows[${row}].cells[${col}].getBoundingClientRect();
                return {x: r.left + r.width / 2, y: r.top + r.height / 2};
            })()`);
            await b.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [{x, y}]});
            await b.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
        };
        const stripNames = `[...document.querySelectorAll(".player_panel:not([hidden]) .player_name")].map(el => el.textContent)`;
        const active = 'document.querySelector(".player_panel.active .player_name")?.textContent';
        await pick(1);
        assert.equal(await b.evaluate('document.getElementById("ng_flip").checked'), false);
        await click("ng_flip");
        await click("play_local");
        assert.deepEqual(await b.evaluate(stripNames), ["Black", "White"]);
        assert.equal(await b.evaluate(active), "White");
        await tap(16, 8);
        await tap(14, 8);
        assert.equal(await b.evaluate(active), "Black");
        assert.equal(await b.evaluate('document.getElementById("board_table").classList.contains("flipped")'), true);
        assert.deepEqual(await b.evaluate(stripNames), ["White", "Black"]);
        await tap(1, 2);
        assert.equal(await b.evaluate('document.getElementById("confirm_button").disabled'), false);
        await click("confirm_button");
        assert.equal(await b.evaluate('controller.game.board.walls.horizontal[0][1]'), true);
        assert.equal(await b.evaluate('controller.worker'), null);
        await load(b, base + "?again");
        assert.equal(await b.evaluate("controller.game.turn"), 2);
        assert.equal(await b.evaluate("controller.game.flipEachTurn"), true);
        await click("resign_button");
        await click("resign_button");

        // Use a short saved map to finish through the normal result card.
        await b.evaluate(`(() => {
            const map = QMaps.clean({name: "Phone test", size: 5, width: 7, bottom: [4, 3], top: [0, 3],
                goals: {bottom: [[3, 3]], top: [[4, 3]]}, walls: {bottom: 0, top: 0}});
            const editor = controller.view.mapEditor;
            editor.select(editor.keep(map));
        })()`);
        await click("play_local");
        await tap(8, 6);
        await tap(6, 6);
        assert.match(await b.evaluate('document.getElementById("result_title").textContent'), /^White wins/);
        await click("result_analyze");
        for (let i = 0; i < 100; i++) {
            if (await b.evaluate('document.getElementById("analysis_chance").textContent.includes("%")')) break;
            await sleep(100);
        }
        assert.match(await b.evaluate('document.getElementById("analysis_chance").textContent'), /White win chance \d+%/);
        assert.deepEqual(await b.evaluate(stripNames), ["Black", "White"]);
        await click("analysis_exit");
        await click("result_new_game");

        await pick(2);
        const startBottom = await b.evaluate('document.getElementById("play_local").getBoundingClientRect().bottom');
        assert.ok(startBottom > 0 && startBottom <= 700, `Start game is visible at y=${startBottom}`);
        await click("play_local");
        assert.deepEqual(await b.evaluate(stripNames), ["Black", "Blue", "White", "Green"]);
        assert.equal(await b.evaluate(active), "White");
        const bounds = await b.evaluate(`[...document.querySelectorAll(".player_panel:not([hidden]), #board_table, .main_row")]
            .map(el => el.getBoundingClientRect().toJSON())`);
        assert.ok(bounds.every(r => r.width > 0 && r.left >= 0 && r.right <= 393 && r.bottom <= 700));
        await tap(1, 2);
        await click("confirm_button");
        assert.equal(await b.evaluate(active), "Green");
        assert.equal(await b.evaluate('document.querySelector(".player_panel.bottom .wall_num").textContent'), "4 fences");
        await b.send("Emulation.setDeviceMetricsOverride", {width: 1280, height: 800, deviceScaleFactor: 1, mobile: false});
        const desktop = await b.evaluate(`[document.getElementById("board_table"), document.querySelector(".player_row.top")]
            .map(el => el.getBoundingClientRect().toJSON())`);
        assert.ok(desktop[0].right < desktop[1].left && desktop[1].right <= 1280);
        await load(b, base + "?labs=0");
        assert.equal(await b.evaluate('document.getElementById("ng_game_type").hidden'), true);
        assert.equal(await b.evaluate('localStorage.getItem("quoridorLabs")'), null);
        assert.equal(await b.evaluate('Object.values(GameRecorder.savedGames()).some(r => r.type === "local-four")'), true);
    } finally {
        if (b) await b.close();
        server.close();
    }
});
