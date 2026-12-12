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
    .find(p => fs.existsSync(p) && !process.env.CI);  // skipped on GitHub (CI=true): these real-Chrome tests flaked there and blocked
// the 1.0.10 and 1.0.11 deploys on 12/6. They still run on this PC before every release.
const SRC = path.join(__dirname, "..", "src");
const TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
    ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json"};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function serve(scope = "/", override = () => null) {
    const server = http.createServer((req, res) => {
        const requestPath = decodeURIComponent(req.url.split("?")[0]);
        if (!requestPath.startsWith(scope)) {
            res.writeHead(404).end();
            return;
        }
        const url = "/" + requestPath.slice(scope.length);
        const file = path.join(SRC, url === "/" ? "index.html" : url);
        if (!file.startsWith(SRC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, {"Content-Type": TYPES[path.extname(file)] || "application/octet-stream"});
        const body = override(url);
        if (body === null) fs.createReadStream(file).pipe(res);
        else res.end(body);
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
            localStorage.setItem("quoridorEvalHidden", "1"); localStorage.setItem("quoridorColorHeadStart", "-2"); localStorage.setItem("quoridorLevel", "good_level"); localStorage.setItem("quoridorTheme", "light");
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

        await b.evaluate(`GameRecorder.setSharing(false); document.getElementById("play_first").click();
            controller.chances[0] = 0.42; controller.view._renderWinChance();`);
        assert.equal(await b.evaluate("controller.view.gameCompetitive"), true);
        assert.match(await b.evaluate('document.getElementById("win_chance").textContent'), /42%/);
        await b.evaluate('document.getElementById("win_chance").click()');
        assert.match(await b.evaluate('document.getElementById("win_chance").textContent'), /42%/);
    } finally {
        if (b) await b.close();
        server.close();
    }
});

test("Labs two-player Analysis and public four-player modes work on a phone", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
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
        await b.evaluate("GameRecorder.setSharing(false)");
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

        await load(b, base + "?labs=0");
        assert.deepEqual(await b.evaluate("controller.view.modeTrack.buttons.map(button => button.textContent)"), ["Vs bot", "4 players"]);
        assert.equal(await b.evaluate(`document.querySelector('[data-go="tactics"]').hidden`), false);
        await pick(1);
        const startBottom = await b.evaluate('document.getElementById("play_local").getBoundingClientRect().bottom');
        assert.ok(startBottom > 0 && startBottom <= 700, `Start game is visible at y=${startBottom}`);
        assert.equal(await b.evaluate('document.getElementById("ng_four_level").value'), "hard");
        await b.evaluate(`document.getElementById("ng_bot_seats").value = "1,2";
            document.getElementById("ng_bot_seats").dispatchEvent(new Event("change"))`);
        await click("play_local");
        assert.deepEqual(await b.evaluate(stripNames), ["Black Bot", "Blue", "White", "Green Bot"]);
        assert.match(await b.evaluate('document.getElementById("win_chance").textContent'), /^Bots \d+%$/);
        await tap(16, 8);
        await tap(14, 8);
        for (let i = 0; i < 60 && await b.evaluate("controller.game.turn < 3"); i++) await sleep(100);
        assert.equal(await b.evaluate("controller.game.turn"), 3);
        assert.equal(await b.evaluate(active), "Blue");
        assert.ok(await b.evaluate("controller.recorder.rec.moves.slice(1).every(m => m.stats.teamChance >= 0)"));
        await click("resign_button");
        await click("resign_button");

        await pick(1);
        await b.evaluate(`document.getElementById("ng_bot_seats").value = "";
            document.getElementById("ng_bot_seats").dispatchEvent(new Event("change"))`);
        assert.equal(await b.evaluate('document.getElementById("ng_four_level").hidden'), true);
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
        assert.equal(await b.evaluate('document.getElementById("ng_game_type").hidden'), false);
        assert.equal(await b.evaluate("controller.game.type"), "local-four");
        assert.equal(await b.evaluate("controller.game.turn"), 1);
        assert.equal(await b.evaluate('localStorage.getItem("quoridorLabs")'), null);
        assert.equal(await b.evaluate('Object.values(GameRecorder.savedGames()).some(r => r.type === "local-four")'), true);

        await b.send("Emulation.setDeviceMetricsOverride", {width: 393, height: 700, deviceScaleFactor: 1, mobile: true});
        await load(b, base + "?labs=0");
        await b.evaluate(`controller.view.showAbout(); controller.view.pages.showAboutTab("settings");`);
        assert.equal(await b.evaluate('document.getElementById("confirm_moves").checkVisibility()'), true);
        await click("confirm_moves");
        await click("about_close_button");
        assert.equal(await b.evaluate('document.getElementById("confirm_button").checkVisibility()'), false);
        await tap(1, 6);
        assert.equal(await b.evaluate("controller.game.turn"), 2);
        await load(b, base + "?labs=0");
        assert.equal(await b.evaluate('document.getElementById("confirm_moves").checked'), false);

        const [row, col] = await b.evaluate(`(async () => {
            const tactics = controller.view.tactics;
            await tactics.open();
            const puzzle = tactics.puzzles.find(p => p.move[1] && !tactics.progress.results[p.id]);
            tactics.pick(puzzle);
            const [r, c] = puzzle.move[1];
            return [2 * r + 1, 2 * c];
        })()`);
        await tap(row, col);
        assert.equal(await b.evaluate("controller.view.tactics.result"), "solved");
    } finally {
        if (b) await b.close();
        server.close();
    }
});

test("disabling Labs leaves a Perfect game available for a later Labs visit", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        const base = `http://127.0.0.1:${server.address().port}/`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        await load(b, base + "?labs=1");
        const id = await b.evaluate(`(() => {
            GameRecorder.setSharing(false);
            const recorder = new GameRecorder();
            recorder.start("perfect", true, "Perfect", {human: 0, bot: 0}, QMaps.clean({size: 5}));
            recorder.move("human", [[3, 2], null, null]);
            recorder.move("bot", [[1, 2], null, null]);
            return recorder.rec.id;
        })()`);
        const record = `GameRecorder.savedGames()[${JSON.stringify(id)}]`;
        await load(b, base + "?labs=0");
        assert.equal(await b.evaluate("controller.worker === null && controller.game === null"), true);
        assert.equal(await b.evaluate(`${record}.aborted`), undefined);
        assert.equal(await b.evaluate(`controller.view.resumeGame(${record}); controller.game === null`), true);
        await load(b, base + "?labs=1");
        assert.equal(await b.evaluate("controller.recorder.rec?.id"), id);
        assert.equal(await b.evaluate("controller.numOfMCTSSimulations"), "perfect");
    } finally {
        if (b) await b.close();
        server.close();
    }
});

test("the public app caches puzzles on first use and the scoped Labs URL works offline",
    {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const scope = "/quoridor-ai/", server = await serve(scope);
    let b;
    try {
        b = await browser();
        const base = `http://127.0.0.1:${server.address().port}${scope}`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await load(b, base);
        await b.evaluate("GameRecorder.setSharing(false); navigator.serviceWorker.ready.then(() => true)");
        await b.evaluate(`navigator.serviceWorker.controller ? true :
            new Promise(resolve => navigator.serviceWorker.addEventListener("controllerchange", () => resolve(true), {once: true}))`);
        const cached = () => b.evaluate(`caches.open("quoridor-ai-cache-v" + APP_VERSION).then(cache =>
            cache.keys()).then(requests => requests.map(request => new URL(request.url).pathname.slice(${scope.length})))`);
        const deferred = ["js/online.js", "js/solve-map.js", "js/solve-card.js", "js/solve-worker.js",
            "js/perfect-worker.js", "js/prover.js", "data/puzzles.json", "data/puzzles-multi.json",
            "data/puzzles-middle.json", "data/puzzles-calc.json", "data/puzzles-hard.json", "data/puzzles-small-hard.json",
            "data/puzzles-small-search.json"];
        const entries = await b.evaluate(`performance.getEntriesByType("resource").map(entry =>
            new URL(entry.name).pathname.slice(${scope.length}))`);
        assert.ok([...await cached(), ...entries].every(asset => !deferred.includes(asset)));
        assert.equal(await b.evaluate("typeof QEngineAny"), "undefined");
        assert.equal(await b.evaluate("controller.view.online"), null);
        await b.evaluate(`document.getElementById("welcome_close").click();
            document.querySelector('[data-go="tactics"]').click()`);
        for (let i = 0; i < 50 && !(await cached()).includes("data/puzzles.json"); i++) await sleep(100);
        assert.ok((await cached()).includes("data/puzzles.json"));
        // Without Labs: the one-move set, the hard set, and the multi-move puzzles where both sides hold fences.
        for (let i = 0; i < 50 && !await b.evaluate("!!controller.view.tactics.puzzles"); i++) await sleep(100);
        const both = require("../src/data/puzzles-multi.json").filter(p => p.position.left.every(n => n >= 1)).length;
        assert.equal(both, 11);
        assert.equal(await b.evaluate("controller.view.tactics.puzzles.length"),
            require("../src/data/puzzles.json").length + require("../src/data/puzzles-hard.json").length + both);
        assert.equal(await b.evaluate("controller.view.tactics.puzzles.length"), 308 + 23);

        await load(b, base + "?labs=1");
        assert.equal(await b.evaluate("!!controller.view.online && typeof QSolveMap !== 'undefined'"), true);
        await new Promise(resolve => server.close(resolve));
        await load(b, base + "?labs=1");
        assert.equal(await b.evaluate("location.search"), "?labs=1");
        assert.equal(await b.evaluate("controller.view.labs && !!controller.view.online"), true);
        await b.evaluate("controller.view.tactics.open()");
        // Labs serves the calculation, both hard, multi-move and small-board search sets, kept offline from the first Labs visit.
        assert.equal(await b.evaluate("controller.view.tactics.puzzles.length"),
            ["calc", "hard", "small-hard", "multi", "small-search"].reduce((n, set) => n + require(`../src/data/puzzles-${set}.json`).length, 0));
        assert.equal(await b.evaluate("window.pageError"), undefined);
    } finally {
        if (b) await b.close();
        if (server.listening) server.close();
    }
});

test("a waiting release installs into its own cache while the existing page still runs",
    {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const sw = fs.readFileSync(path.join(SRC, "sw.js"), "utf8");
    const style = fs.readFileSync(path.join(SRC, "style.css"), "utf8");
    const current = sw.match(/quoridor-ai-cache-v([0-9.]+)/)[1];  // read, not hardcoded, so each release passes
    const previous = sw.replace(/quoridor-ai-cache-v[0-9.]+/, "quoridor-ai-cache-v1.0.9") + "\n// Previous release";
    let updated = false;
    const server = await serve("/quoridor-ai/", url => {
        if (url === "/sw.js" && !updated) return previous;
        if (url === "/style.css") return style + (updated ? "\n/* new release */" : "\n/* existing release */");
        return null;
    });
    let b;
    try {
        b = await browser();
        const base = `http://127.0.0.1:${server.address().port}/quoridor-ai/`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await load(b, base);
        await b.evaluate(`GameRecorder.setSharing(false);
            navigator.serviceWorker.ready.then(() => navigator.serviceWorker.controller ? true :
                new Promise(resolve => navigator.serviceWorker.addEventListener("controllerchange", () => resolve(true), {once: true})))`);
        const cacheStyle = version => b.evaluate(`caches.open("quoridor-ai-cache-v${version}").then(cache =>
            cache.match("style.css")).then(response => response?.text())`);
        assert.match(await cacheStyle("1.0.9"), /existing release/);
        assert.equal(await b.evaluate("APP_VERSION"), current);
        updated = true;
        await b.evaluate("navigator.serviceWorker.ready.then(registration => registration.update()).then(() => true)");
        const waits = () => b.evaluate("navigator.serviceWorker.ready.then(registration => !!registration.waiting)");
        for (let i = 0; i < 50 && !(await waits()); i++) await sleep(100);
        assert.equal(await waits(), true);
        assert.match(await cacheStyle("1.0.9"), /existing release/);
        assert.match(await cacheStyle(current), /new release/);
        assert.match(await b.evaluate('fetch("style.css").then(response => response.text())'), /existing release/);
    } finally {
        if (b) await b.close();
        server.close();
    }
});

test("Tactics flips the solver to head up, aligns the step counter, and opens in Analysis",
    {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        const base = `http://127.0.0.1:${server.address().port}/`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        await b.send("Emulation.setDeviceMetricsOverride", {width: 393, height: 700, deviceScaleFactor: 1, mobile: true});
        await load(b, base);
        await b.evaluate(`GameRecorder.setSharing(false); document.getElementById("welcome_close").click();
            document.querySelector('[data-go="tactics"]').click()`);
        for (let i = 0; i < 50 && !await b.evaluate("!!controller.view.tactics.puzzles"); i++) await sleep(100);

        // Pick Jason's "Win in 8" puzzle where Black originally headed down (humanFirst=true).
        await b.evaluate(`controller.view.tactics.pick(controller.view.tactics.puzzles.find(p => p.id === "selfplay-9x9-20155:43"))`);
        const setup = await b.evaluate(`(() => {
            const t = controller.view.tactics, board = document.getElementById("board_table");
            const r0 = board.rows[0].cells[0].getBoundingClientRect().top;
            const p0 = document.getElementById("pawn0").getBoundingClientRect().top;
            const p1 = document.getElementById("pawn1").getBoundingClientRect().top;
            const strips = [...document.querySelectorAll(".player_panel:not([hidden]) .player_name")].map(el => el.textContent);
            const bounds = [...document.querySelectorAll(".player_panel:not([hidden]), #board_table, #tactics_panel")]
                .map(el => el.getBoundingClientRect().toJSON());
            return {
                flipped: t.oriented.flipped,
                goal: document.getElementById("tactics_goal").textContent,
                goalHidden: document.getElementById("tactics_goal").hidden,
                detail: document.getElementById("tactics_detail").textContent,
                analyzeHidden: document.getElementById("tactics_analyze").hidden,
                strips, r0, p0, p1, bounds,
                goalRow0IsBlack: board.classList.contains("human_dark") && board.rows[0].cells[0].classList.contains("goal_bottom"),
            };
        })()`);
        assert.equal(setup.flipped, true);
        assert.equal(setup.goalHidden, false);
        assert.equal(setup.goal, "Black to move, reach the top");
        assert.match(setup.detail, /Win in 8/);
        assert.equal(setup.analyzeHidden, true, "no Analyze before solving or giving up");
        assert.deepEqual(setup.strips, ["White", "Black"]);
        assert.equal(setup.goalRow0IsBlack, true);
        assert.ok(setup.r0 < setup.p0 && setup.p0 < setup.p1, "Black starts below White and heads up to row 0");
        assert.ok(setup.bounds.every(r => r.width > 0 && r.left >= 0 && r.right <= 393 && r.bottom <= 700),
            "Tactics fits on a 393x700 phone: " + JSON.stringify(setup.bounds));

        // Open Analysis before solving, try a move, check eval, and return to Tactics.
        await b.evaluate('document.getElementById("tactics_analyze").click()');
        assert.equal(await b.evaluate('document.querySelector(".app").classList.contains("analyzing")'), true);
        assert.equal(await b.evaluate('document.querySelector(".app").classList.contains("tactics")'), false);
        assert.equal(await b.evaluate('document.getElementById("analysis_exit").textContent'), "Back to puzzle");
        assert.equal(await b.evaluate('document.getElementById("analysis_ply").textContent'), "Ply 0 / 15");
        assert.deepEqual(await b.evaluate('[...document.querySelectorAll(".player_panel:not([hidden]) .player_name")].map(el => el.textContent)'),
            ["White", "Black"]);
        await b.evaluate(`controller.view.analysis.play(controller.view.tactics.oriented.move)`);
        assert.equal(await b.evaluate('document.getElementById("analysis_ply").textContent'), "Ply 1 / 15");
        for (let i = 0; i < 100 && !await b.evaluate('document.getElementById("analysis_chance").textContent.includes("%")'); i++) await sleep(100);
        assert.match(await b.evaluate('document.getElementById("analysis_chance").textContent'), /Black win chance \d+%/);
        await b.evaluate('document.getElementById("analysis_exit").click()');
        assert.equal(await b.evaluate('document.querySelector(".app").classList.contains("tactics")'), true);
        assert.equal(await b.evaluate('controller.view.tactics.accepting'), true);

        // Solve by clicking Black's pawn and the winning jump square above White.
        const clickCell = async (r, c) => {
            const {x, y} = await b.evaluate(`(() => {
                const rect = document.getElementById("board_table").rows[${r * 2}].cells[${c * 2}].getBoundingClientRect();
                return {x: rect.left + rect.width / 2, y: rect.top + rect.height / 2};
            })()`);
            await b.send("Input.dispatchMouseEvent", {type: "mousePressed", x, y, button: "left", clickCount: 1});
            await b.send("Input.dispatchMouseEvent", {type: "mouseReleased", x, y, button: "left", clickCount: 1});
        };
        await clickCell(5, 4);
        await clickCell(3, 4);
        assert.equal(await b.evaluate('controller.view.tactics.result'), "solved");
        assert.equal(await b.evaluate('document.getElementById("tactics_step").textContent'), "Move 1 of 8 · Black e6");
        await b.evaluate('document.getElementById("tactics_back").click()');
        assert.equal(await b.evaluate('document.getElementById("tactics_step").textContent'), "Move 0 of 8");
        await b.evaluate('document.getElementById("tactics_forward").click(); document.getElementById("tactics_forward").click();');
        assert.equal(await b.evaluate('document.getElementById("tactics_step").textContent'), "Move 1 of 8 · White e4");
        await b.evaluate('document.getElementById("tactics_forward").click()');
        assert.equal(await b.evaluate('document.getElementById("tactics_step").textContent'), "Move 2 of 8 · Black f6");

        // Open Analysis after solving at ply 3: moves played so far carry over and rail Tactics returns.
        await b.evaluate('document.getElementById("tactics_analyze").click()');
        assert.equal(await b.evaluate('document.getElementById("analysis_ply").textContent'), "Ply 3 / 15");
        assert.equal(await b.evaluate('document.querySelectorAll("#analysis_moves button").length'), 15);
        for (let i = 0; i < 100 && !await b.evaluate('document.getElementById("analysis_chance").textContent.includes("%")'); i++) await sleep(100);
        assert.match(await b.evaluate('document.getElementById("analysis_chance").textContent'), /Black win chance \d+%/);
        await b.evaluate('document.querySelector(\'[data-go="tactics"]\').click()');
        assert.equal(await b.evaluate('controller.view.tactics.ply'), 3);

        // On desktop, test drag-to-solve and fence hover preview + placement on flipped Black puzzles.
        await b.send("Emulation.setDeviceMetricsOverride", {width: 1280, height: 800, deviceScaleFactor: 1, mobile: false});
        await b.evaluate(`controller.view.tactics.pick(controller.view.tactics.puzzles.find(p => p.id === "small-5x5-6752:5"))`);
        const drag = await b.evaluate(`(() => {
            const t = controller.view.tactics, board = document.getElementById("board_table");
            const from = t.oriented.position.bottom, to = t.oriented.move[0];
            const a = board.rows[from[0] * 2].cells[from[1] * 2].getBoundingClientRect();
            const c = board.rows[to[0] * 2].cells[to[1] * 2].getBoundingClientRect();
            return {x1: a.left + a.width / 2, y1: a.top + a.height / 2, x2: c.left + c.width / 2, y2: c.top + c.height / 2};
        })()`);
        await b.send("Input.dispatchMouseEvent", {type: "mousePressed", x: drag.x1, y: drag.y1, button: "left", clickCount: 1});
        await b.send("Input.dispatchMouseEvent", {type: "mouseMoved", x: drag.x2, y: drag.y2, buttons: 1});
        await b.send("Input.dispatchMouseEvent", {type: "mouseReleased", x: drag.x2, y: drag.y2, button: "left", clickCount: 1});
        assert.equal(await b.evaluate('controller.view.tactics.result'), "solved");

        await b.evaluate(`controller.view.tactics.pick(controller.view.tactics.puzzles.find(p => p.id === "small-5x5-5194:5"))`);
        const fenceSolved = await b.evaluate(`(() => {
            const t = controller.view.tactics, [, h] = t.oriented.move;
            const slot = View.wallCell(document.getElementById("board_table"), "h", h[0], h[1]);
            slot.onmouseenter();
            const preview = !!slot.querySelector(".horizontal_wall.shadow");
            slot.click();
            return {flipped: t.oriented.flipped, preview, result: t.result};
        })()`);
        assert.deepEqual(fenceSolved, {flipped: true, preview: true, result: "solved"});

        // Returning to Play keeps normal games unflipped.
        await b.evaluate('document.querySelector(\'[data-go="play"]\').click()');
        await b.evaluate('document.getElementById("play_first").click()');
        assert.equal(await b.evaluate('document.getElementById("board_table").classList.contains("flipped")'), false);
        assert.equal(await b.evaluate('controller.game.board.pawns[0].isHumanSide'), true);
        assert.equal(await b.evaluate("window.pageError"), undefined);
    } finally {
        if (b) await b.close();
        server.close();
    }
});

test("Tactics logs attempts with solve time, wrong moves, Analyze/hint flags, summary line, and JSON copy",
    {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        const base = `http://127.0.0.1:${server.address().port}/`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        await b.send("Emulation.setDeviceMetricsOverride", {width: 393, height: 700, deviceScaleFactor: 1, mobile: true});
        await load(b, base);
        await b.evaluate(`GameRecorder.setSharing(false); document.getElementById("welcome_close").click();
            document.querySelector('[data-go="tactics"]').click()`);
        for (let i = 0; i < 50 && !await b.evaluate("!!controller.view.tactics.puzzles"); i++) await sleep(100);

        // Fresh visit: no attempts yet, so the results row stays hidden.
        assert.equal(await b.evaluate('document.getElementById("tactics_results").hidden'), true);

        // 1) Wrong move, then solve.
        await b.evaluate(`(() => {
            const t = controller.view.tactics;
            t.pick(t.puzzles.find(p => p.id === "small-5x5-6752:5"));
            const wrong = t.oriented.refutes[0][0];
            t.play(wrong);
            // No Retry tap: a wrong move leaves the board open.
            t.play(t.oriented.move);
        })()`);
        const afterFirst = await b.evaluate(`(() => {
            const bounds = [...document.querySelectorAll(".player_panel:not([hidden]), #board_table, #tactics_panel")]
                .map(el => el.getBoundingClientRect().toJSON());
            return {
                hidden: document.getElementById("tactics_results").hidden,
                summary: document.getElementById("tactics_summary").textContent,
                bounds
            };
        })()`);
        assert.equal(afterFirst.hidden, false);
        assert.match(afterFirst.summary, /^0 solved · 1 missed · avg /);
        assert.ok(afterFirst.bounds.every(r => r.width > 0 && r.left >= 0 && r.right <= 393 && r.bottom <= 700),
            "Tactics with results row fits on a 393x700 phone: " + JSON.stringify(afterFirst.bounds));

        // 2) Open Analyze before solving, return, then solve.
        await b.evaluate(`(() => {
            const t = controller.view.tactics;
            t.pick(t.puzzles.find(p => p.id === "small-5x5-5194:5"));
            document.getElementById("tactics_analyze").click();
        })()`);
        await b.evaluate(`(() => {
            document.getElementById("analysis_exit").click();
            const t = controller.view.tactics;
            t.play(t.oriented.move);
        })()`);

        // 3) Click Give up (usedHint = true, solved = false).
        await b.evaluate(`(() => {
            const t = controller.view.tactics;
            t.pick(t.puzzles.find(p => p.id === "selfplay-9x9-20155:43"));
            t.pickedAt = 0;  // past the double-tap guard
            document.getElementById("tactics_next").click();
        })()`);

        // 4) Clean first-try solve.
        await b.evaluate(`(() => {
            const t = controller.view.tactics;
            const next = t.puzzles.find(p => !["small-5x5-6752:5", "small-5x5-5194:5", "selfplay-9x9-20155:43"].includes(p.id));
            t.pick(next);
            t.play(t.oriented.move);
        })()`);

        const logged = await b.evaluate(`(() => {
            const saved = JSON.parse(localStorage.getItem("quoridorTactics"));
            return {
                summary: document.getElementById("tactics_summary").textContent,
                attempts: saved.attempts
            };
        })()`);
        assert.match(logged.summary, /^1 solved · 3 missed · avg /);
        assert.equal(logged.attempts.length, 4);
        assert.equal(logged.attempts[0].puzzle, "small-5x5-6752:5");
        assert.equal(logged.attempts[0].solved, true);
        assert.equal(logged.attempts[0].firstTry, false);
        assert.equal(logged.attempts[0].wrongMoves.length, 1);
        assert.equal(logged.attempts[0].usedAnalyze, false);
        assert.equal(logged.attempts[0].usedHint, false);
        assert.equal(logged.attempts[0].app, await b.evaluate("APP_VERSION"));
        assert.equal(typeof logged.attempts[0].ms, "number");
        assert.equal(logged.attempts[1].usedAnalyze, true);
        assert.equal(logged.attempts[1].solved, true);
        assert.equal(logged.attempts[1].firstTry, false);
        assert.equal(logged.attempts[2].solved, false);
        assert.equal(logged.attempts[2].usedHint, true);
        assert.equal(logged.attempts[3].solved, true);
        assert.equal(logged.attempts[3].firstTry, true);
        assert.deepEqual(logged.attempts[3].wrongMoves, []);

        // Copy results writes valid JSON and announces Copied.
        const copied = await b.evaluate(`(async () => {
            let text = null;
            Object.defineProperty(navigator, "clipboard", {
                configurable: true,
                value: {writeText: async s => { text = s; }}
            });
            await controller.view.tactics.copyResults();
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            return {
                text,
                status: document.getElementById("tactics_copy_status").textContent
            };
        })()`);
        assert.equal(copied.status.trim(), "Copied");
        const parsed = JSON.parse(copied.text);
        assert.equal(parsed.summary.total, 4);
        assert.equal(parsed.summary.solved, 1);
        assert.equal(parsed.summary.missed, 3);
        assert.equal(parsed.attempts.length, 4);

        // Leaving after Analyze counts as a miss, a later solve is not a first try, and another tab's attempt survives.
        const later = await b.evaluate(`(() => {
            const t = controller.view.tactics;
            const used = JSON.parse(localStorage.getItem("quoridorTactics"));
            const open = t.puzzles.filter(p => !used.results[p.id]);
            used.attempts.push({puzzle: "other-tab", time: "2020-01-01T00:00:00.000Z", ms: 1, solved: true, firstTry: true});
            localStorage.setItem("quoridorTactics", JSON.stringify(used));
            t.pick(open[0]);
            document.getElementById("tactics_analyze").click();
            document.getElementById("analysis_exit").click();
            t.pick(open[1]);
            t.pick(open[0]);
            t.play(t.oriented.move);
            const saved = JSON.parse(localStorage.getItem("quoridorTactics")).attempts;
            const result = {total: saved.length, other: saved.some(a => a.puzzle === "other-tab"),
                mine: saved.filter(a => a.puzzle === open[0].id).map(a => [a.solved, a.firstTry])};
            used.attempts.pop();
            localStorage.setItem("quoridorTactics", JSON.stringify(used));
            t.progress.attempts = used.attempts;
            return result;
        })()`);
        assert.deepEqual(later, {total: 7, other: true, mine: [[false, false], [true, false]]});

        // Reload keeps all attempts in localStorage and shows the summary line.
        await load(b, base);
        await b.evaluate(`document.querySelector('[data-go="tactics"]').click()`);
        for (let i = 0; i < 50 && !await b.evaluate("!!controller.view.tactics.puzzles"); i++) await sleep(100);
        assert.equal(await b.evaluate('JSON.parse(localStorage.getItem("quoridorTactics")).attempts.length'), 4);
        assert.match(await b.evaluate('document.getElementById("tactics_summary").textContent'), /^1 solved · 3 missed · avg /);
        assert.equal(await b.evaluate("window.pageError"), undefined);
    } finally {
        if (b) await b.close();
        server.close();
    }
});

test("Tactics puzzle links open unsolved, log nothing, keep Labs off, and never strand the player",
    {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        const base = `http://127.0.0.1:${server.address().port}/`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        await load(b, base);
        await b.evaluate(`GameRecorder.setSharing(false); document.getElementById("welcome_close").click()`);
        const until = async expr => {
            for (let i = 0; i < 50; i++) {
                if (await b.evaluate(expr).catch(() => false)) return;
                await sleep(100);
            }
            assert.fail("Timed out: " + expr);
        };
        const on = id => until(`controller.view.tactics.puzzle?.id === "${id}"`);
        const follow = async id => {
            await b.evaluate(`location.hash = "puzzle=${id}"`);
            await on(id);
        };
        const STATE = `(() => {
            const t = controller.view.tactics, next = document.getElementById("tactics_next");
            return {result: t.result, button: next.textContent, enabled: !next.disabled,
                log: t.progress.attempts.length, rating: QTactics.replayRatings(t.progress.attempts, t.puzzles).player};
        })()`;
        const [a, c] = ["small-5x5-6752:5", "small-5x5-5194:5"];

        await follow(a);
        await b.evaluate(`controller.view.tactics.play(controller.view.tactics.oriented.move)`);
        const solved = await b.evaluate(STATE);
        assert.equal(solved.button, "Next puzzle");
        assert.equal(await b.evaluate("location.search"), "");

        // A reload keeps the puzzle as it was, with the way on.
        await load(b, base + "#puzzle=" + a);
        await on(a);
        assert.deepEqual(await b.evaluate(STATE), solved);

        // The link to a solved puzzle, followed from another one, opens it unsolved and logs nothing.
        await follow(c);
        await follow(a);
        assert.deepEqual(await b.evaluate(STATE), {...solved, result: "ready", button: "Give up"});

        // A link followed from Analysis opens when the page comes back to Tactics.
        await b.evaluate(`document.getElementById("tactics_analyze").click(); location.hash = "puzzle=${c}"`);
        await on(c);

        // A puzzle from the Labs set opens without turning Labs on, and does not block remembering later ones.
        const multi = require("../src/data/puzzles-multi.json")[0].id;
        await follow(multi);
        assert.equal(await b.evaluate('localStorage.getItem("quoridorLabs")'), null);
        assert.equal(await b.evaluate("location.search"), "");
        await b.evaluate("delete controller.view.tactics.progress.owed");
        await follow(a);
        assert.equal(await b.evaluate("controller.view.tactics.progress.owed"), undefined);
        await follow(c);
        assert.equal(await b.evaluate("controller.view.tactics.progress.owed"), a);

        // Labs on in this browser: the copied link still carries no labs flag.
        await load(b, base + "?labs=1#puzzle=" + a);
        await on(a);
        assert.equal(await b.evaluate("location.search"), "");
        assert.equal(await b.evaluate("window.pageError"), undefined);
    } finally {
        if (b) await b.close();
        server.close();
    }
});

test("the pawn's move dots and a fence preview never show together", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve(), b = await browser();
    try {
        await b.send("Emulation.setDeviceMetricsOverride", {width: 393, height: 700, deviceScaleFactor: 1, mobile: true});
        await load(b, "http://127.0.0.1:" + server.address().port + "/");
        await b.evaluate('localStorage.setItem("quoridorShareGames", "0"); document.querySelector(\'.rail [data-go="tactics"]\').click()');
        for (let i = 0; i < 50 && !await b.evaluate('!!controller.view.tactics.accepting'); i++) await sleep(100);
        const got = await b.evaluate(`(() => {
            const v = controller.view, board = v.htmlBoardTable;
            v.pointerType = "touch";
            v.confirmMovesSetting.checked = true;
            v.setUIForTouchDevice();
            // The first puzzle is a random pick, and some leave no fence to place.
            v.tactics.pickFresh(v.tactics.puzzles.find(p => p.position.left.every(n => n > 0)));
            const pawnCell = () => v.htmlPawns[v.game.pawnIndexOfTurn].parentElement;
            const slot = () => [...board.querySelectorAll("td")].find(td => td.onclick && (td.parentElement.rowIndex % 2 || td.cellIndex % 2));
            const press = el => el.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0, pointerType: "touch"}));
            const state = () => [v.pawnPicked(), board.querySelectorAll(".horizontal_wall.shadow, .vertical_wall.shadow").length > 0];
            // One tap whose press lands on the pawn and whose click lands on a fence line.
            press(pawnCell()); slot().click(); window.dispatchEvent(new PointerEvent("pointerup"));
            const oneTap = state();
            // A fence shown by other means while the pawn is picked puts the pawn down.
            v.skipClick = false; slot().click();
            const fence = state();
            press(pawnCell()); window.dispatchEvent(new PointerEvent("pointerup"));
            return {oneTap, fence, pawn: state()};
        })()`);
        assert.deepEqual(got.oneTap, [true, false]);
        assert.deepEqual(got.fence, [false, true]);
        assert.deepEqual(got.pawn, [true, false]);
    } finally {
        await b.close();
        server.close();
    }
});

test("a linked device pulls the other one's tactics tries and maps, and a deleted map stays deleted", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve(), b = await browser();
    try {
        await load(b, "http://127.0.0.1:" + server.address().port + "/");
        const got = await b.evaluate(`(async () => {
            localStorage.setItem("quoridorShareGames", "1");
            const map = {name: "From the phone", size: 5, width: 5, bottom: [4, 2], top: [0, 2], walls: {bottom: 2, top: 2},
                fences: [], barriers: [], goals: {bottom: [[0, 0]], top: [[4, 4]]}};
            const records = [
                {id: "tactics-backup-phone", kind: "tactics", attempts: [{puzzle: "small-5x5-5680:4", solved: true, firstTry: true,
                    wrongMoves: [], ms: 5000, time: "2026-12-07T10:00:00.000Z"}]},
                {id: "maps-backup-phone", kind: "maps", maps: [{id: "m1", map}]},
                {id: "2026-12-07T10-00-00-000Z-abcd", seq: 3, result: "human", moves: [{by: "human", move: [[7, 4], null, null]}]},
                // Still being played on the phone: it stays there.
                {id: "2026-12-07T11-00-00-000Z-open", seq: 9, moves: [{by: "human", move: [[7, 4], null, null]}]}];
            const real = window.fetch, asked = [];
            // The server is faked here, so nothing in this test leaves the machine.
            window.fetch = async (url, options) => {
                if (!String(url).includes("games")) return real(url, options);
                asked.push(options?.method || "GET");
                return new Response(JSON.stringify({games: records}));
            };
            const rec = controller.recorder, editor = controller.view.mapEditor;
            rec.upload = true;
            rec.base = "api/";
            await rec.sync();
            const unlinked = asked.length;
            GameRecorder.setLinked();
            rec.syncedAt = 0;
            await rec.sync();
            const tries = () => JSON.parse(localStorage.getItem(QTactics.STORAGE_KEY)).attempts.length;
            const first = {tries: tries(), maps: editor.saved.map(m => m.id), games: Object.keys(GameRecorder.savedGames()).length};
            records[1] = {id: "maps-backup-phone", kind: "maps", maps: [{id: "m1", map}], gone: ["m1"]};
            rec.syncedAt = 0;
            await rec.sync();
            // This device's own unfinished game is older than the pulled one and must still be there to resume.
            const all = GameRecorder.savedGames();
            all.own = {id: "own", started: "2026-12-07T09:00:00.000Z", seq: 1, moves: [{by: "human", move: [[7, 4], null, null]}]};
            Object.values(all).forEach(r => r.started ??= "2026-12-07T10:00:00.000Z");
            localStorage.setItem("quoridorGames", JSON.stringify(all));
            GameRecorder.closeStale();
            const ownClosed = !!GameRecorder.savedGames().own.aborted;
            return {unlinked, first, ownClosed, tries: tries(), maps: editor.saved.map(m => m.id)};
        })()`);
        assert.equal(got.unlinked, 0, "a device that was never linked asks for nothing");
        assert.deepEqual(got.first, {tries: 1, maps: ["m1"], games: 1});
        assert.equal(got.tries, 1, "the same try is not counted twice");
        assert.deepEqual(got.maps, []);
        assert.equal(got.ownClosed, false, "a pulled game doesn't close this device's open one");
    } finally {
        await b.close();
        server.close();
    }
});

// The map list stays un-hidden inside the closed New game card, and its tall-window layout (no board, one grid cell)
// used to apply to whatever came next: Tactics in a half-screen window showed no board and stacked text (12/7).
test("leaving the map list for another page keeps that page's own layout in a tall window", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        await b.send("Emulation.setDeviceMetricsOverride", {width: 850, height: 950, deviceScaleFactor: 1, mobile: false});
        await load(b, `http://127.0.0.1:${server.address().port}/`);
        await b.evaluate(`GameRecorder.setSharing(false); document.getElementById("welcome_close")?.click()`);
        const go = async place => {
            await b.evaluate(`document.querySelector('.rail [data-go="${place}"]').click()`);
            await sleep(300);
        };
        const box = selector => b.evaluate(`(r => ({top: r.top, bottom: r.bottom, height: r.height}))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);

        await go("maps");
        assert.equal(await b.evaluate(`document.getElementById("map_list").hidden`), false);
        assert.equal((await box("#board_table_container")).height, 0, "the map list itself still has the screen to itself");
        await go("tactics");
        for (let i = 0; i < 40 && !await b.evaluate(`!!document.getElementById("tactics_goal").textContent`); i++) await sleep(100);
        const [top, board, bottom, panel] = [await box(".player_row.top"), await box("#board_table_container"),
            await box(".player_row.bottom"), await box("#tactics_panel")];
        assert.ok(board.height > 400, "the puzzle board is drawn, got " + board.height);
        assert.ok(top.bottom <= board.top && board.bottom <= bottom.top && bottom.bottom <= panel.top,
            "players, board and puzzle text stack without overlapping: " + JSON.stringify({top, board, bottom, panel}));

        for (const place of ["look", "about"]) {
            await go("maps");
            await go(place);
            const shown = await b.evaluate(`getComputedStyle(document.querySelector(".app")).gridTemplateAreas`);
            assert.notEqual(shown, '"setup"', place + " does not inherit the map list's layout");
        }
    } finally {
        if (b) await b.close();
        server.close();
    }
});

// His ask, 2026-12-07: "if you click and drag this slider, it only updates the page when you let go".
test("dragging the game type slider switches the page before it is let go", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        await load(b, `http://127.0.0.1:${server.address().port}/?labs=1`);
        await b.evaluate(`GameRecorder.setSharing(false); document.getElementById("welcome_close")?.click();
            window.picks = []; const pick = controller.view.modeTrack.onPick;
            controller.view.modeTrack.onPick = i => { window.picks.push(i); pick(i); }`);
        const spots = await b.evaluate(`controller.view.modeTrack.buttons.map(el => { const r = el.getBoundingClientRect();
            return {x: r.left + r.width / 2, y: r.top + r.height / 2}; })`);
        const mouse = (type, i) => b.send("Input.dispatchMouseEvent", {type, ...spots[i], button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1});
        const shown = () => b.evaluate(`document.getElementById("new_game_box").dataset.gameType`);
        const ids = await b.evaluate(`controller.view.modeIds`);
        await mouse("mousePressed", 0);
        await mouse("mouseMoved", 1);
        assert.equal(await shown(), ids[1], "the page follows the drag");
        await mouse("mouseMoved", 2);
        assert.equal(await shown(), ids[2]);
        await mouse("mouseReleased", 2);
        assert.deepEqual(await b.evaluate("window.picks"), [1, 2], "letting go does not pick a second time");
        // A plain tap still picks once.
        await mouse("mousePressed", 0);
        await mouse("mouseReleased", 0);
        assert.equal(await shown(), ids[0]);
        assert.deepEqual(await b.evaluate("window.picks"), [1, 2, 0]);

        // Resting on the line between two choices must not flip between them (his catch, 12/7).
        const line = (spots[0].x + spots[1].x) / 2;
        const move = x => b.send("Input.dispatchMouseEvent", {type: "mouseMoved", x, y: spots[0].y, button: "left", buttons: 1});
        await mouse("mousePressed", 0);
        for (const dx of [-4, 4, -4, 10, -10]) await move(line + dx);
        assert.deepEqual(await b.evaluate("window.picks"), [1, 2, 0], "small moves around the line switch nothing");
        await move(spots[1].x);
        for (const dx of [-4, 4, -10]) await move(line + dx);
        assert.deepEqual(await b.evaluate("window.picks"), [1, 2, 0, 1], "and coming back to the line stays put");
        await mouse("mouseReleased", 1);

        // The slider sits in the same place on a page that scrolls and one that does not.
        await b.send("Emulation.setDeviceMetricsOverride", {width: 850, height: 950, deviceScaleFactor: 1, mobile: false});
        const places = [];
        for (const id of ids) {
            await b.evaluate(`controller.view.selectGameType(${JSON.stringify(id)})`);
            await sleep(200);
            places.push(await b.evaluate("Math.round(controller.view.modeTrack.el.getBoundingClientRect().left)"));
        }
        assert.equal(new Set(places).size, 1, "slider left edge per page: " + places);
    } finally {
        if (b) await b.close();
        server.close();
    }
});

// His ask, 2026-12-07: "can you make space play the best move?" while analyzing a tactic.
test("Space walks a tactic's line and plays a sure reply on a side line, in Tactics analysis only", {skip: !CHROME && "no Chrome", timeout: 90000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        await load(b, `http://127.0.0.1:${server.address().port}/`);
        await b.evaluate(`GameRecorder.setSharing(false); document.getElementById("welcome_close")?.click();
            document.querySelector('.rail [data-go="tactics"]').click()`);
        const until = async (expr, what) => {
            for (let i = 0; i < 150; i++) {
                if (await b.evaluate(expr)) return;
                await sleep(200);
            }
            assert.fail("timed out: " + what);
        };
        await until(`!!controller.view.tactics.oriented`, "a puzzle");
        await b.evaluate(`document.getElementById("tactics_analyze").hidden = false; controller.view.tactics.openAnalysis();
            window.a = controller.view.analysis; a.infinite.checked = false; a.jump(0)`);
        const space = async () => {
            for (const type of ["keyDown", "keyUp"])
                await b.send("Input.dispatchKeyEvent", {type, key: " ", code: "Space", windowsVirtualKeyCode: 32, ...(type === "keyDown" ? {text: " "} : {})});
        };
        // A focused button (jump to the end) is not pressed: Space moves one ply along the line.
        await b.evaluate(`a.buttons[3].focus()`);
        await space();
        assert.deepEqual(await b.evaluate(`[a.node.ply, a.node.main]`), [1, true]);
        // His own try: step back and play some other move, then Space answers it, with Keep thinking off.
        await b.evaluate(`a.jump(0); (() => {
            const line = JSON.stringify(a.main[1].move), game = a.node.game;
            const moves = [];
            for (let r = 0; r < game.size; r++) for (let c = 0; c < game.size; c++) moves.push([[r, c], null, null]);
            for (const move of moves) {
                if (JSON.stringify(move) !== line && a.addMove(a.node, move)) { a.play(move); return; }
            }
        })()`);
        assert.equal(await b.evaluate(`a.node.main`), false);
        await space();
        await until(`a.node.ply === 2 || !!a.spaceUnsure`, "a reply or an honest not-sure");
        assert.equal(await b.evaluate(`!!a.spaceWait`), false);
        // Any other analysis leaves Space alone.
        await b.evaluate(`a.record.type = "bot"; a.jump(0)`);
        await space();
        assert.equal(await b.evaluate(`a.node.ply`), 0);
    } finally {
        if (b) await b.close();
        server.close();
    }
});

test("four-seat maps migrate with Labs off and the seat picker only shows on a Labs four-seat map",
    {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        const base = `http://127.0.0.1:${server.address().port}/`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        await load(b, base + "?labs=1");
        const legacy = await b.evaluate(`(() => {
            GameRecorder.setSharing(false);
            const two = {id: "two", map: QMaps.clean({name: "Two"})};
            const four = {id: "four", private: true, map: QMaps.clean({name: "Four", players: 4,
                left: [3, 0], right: [5, 8], goals: {left: [[6, 8]], right: [[2, 0]]},
                walls: {left: 7, right: 2}})};
            const stored = {saved: [two, four]};
            localStorage.setItem("quoridorMaps", JSON.stringify(stored));
            return stored;
        })()`);
        await load(b, base + "?labs=0");
        assert.deepEqual(await b.evaluate('JSON.parse(localStorage.getItem("quoridorMaps")).saved'), [legacy.saved[0]]);
        assert.deepEqual(await b.evaluate('JSON.parse(localStorage.getItem("quoridorMapsFour")).saved'), [legacy.saved[1]]);
        const pickerDisplay = 'getComputedStyle(document.getElementById("map_tool_seat")).display';
        await b.evaluate("controller.view.mapEditor.edit()");
        assert.equal(await b.evaluate(pickerDisplay), "none");
        assert.equal(await b.evaluate("controller.view.mapEditor.publicMapsUrl().endsWith('/maps')"), true);

        // An archived client rewrites the storage key it knows. The four-seat map is still available after reloading.
        await b.evaluate(`(() => {
            const key = "quoridorMaps", stored = JSON.parse(localStorage.getItem(key));
            stored.saved[0].map.name = "Edited by an archived client";
            localStorage.setItem(key, JSON.stringify(stored));
        })()`);
        await load(b, base + "?labs=1");
        assert.equal(await b.evaluate("controller.view.mapEditor.publicMapsUrl().endsWith('/maps?seats=4')"), true);
        assert.deepEqual(await b.evaluate('controller.view.mapEditor.saved.find(m => m.id === "four")'), legacy.saved[1]);
        await b.evaluate(`(() => {
            const ed = controller.view.mapEditor;
            ed.edit("four", ed.saved.find(m => m.id === "four").map);
        })()`);
        assert.equal(await b.evaluate(pickerDisplay), "grid");
    } finally {
        if (b) await b.close();
        server.close();
    }
});

test("Labs four-seat maps open from the editor, run the bot worker, and fit their controls",
    {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        const base = `http://127.0.0.1:${server.address().port}/index.html`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        const viewport = async (width, height) => {
            const mobile = width < 600;
            await b.send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile});
            await b.send("Emulation.setTouchEmulationEnabled", {enabled: mobile});
            await b.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
        };
        const capture = async name => {
            if (!process.env.QUORIDOR_FOURMAP_SCREENS) return;
            const dir = path.join(__dirname, "../docs/screens/fourmap");
            fs.mkdirSync(dir, {recursive: true});
            const {data} = await b.send("Page.captureScreenshot", {format: "png"});
            fs.writeFileSync(path.join(dir, name + ".png"), Buffer.from(data, "base64"));
        };
        const fit = async (selectors, width, height) => {
            const bounds = await b.evaluate(`[...document.querySelectorAll(${JSON.stringify(selectors)})]
                .map(el => ({...el.getBoundingClientRect().toJSON(), id: el.id || el.className}))`);
            assert.ok(bounds.length > 0);
            for (const rect of bounds) {
                assert.ok(rect.width > 0 && rect.left >= 0 && rect.right <= width && rect.bottom <= height,
                    `${rect.id} does not fit ${width} by ${height}: ${JSON.stringify(rect)}`);
            }
        };
        await viewport(393, 700);
        await load(b, base + "?labs=1");
        await b.evaluate(`GameRecorder.setSharing(false);
            document.getElementById("welcome_close").click();
            document.querySelector('[data-go="maps"]').click();
            document.getElementById("map_list_new").click();
            document.getElementById("map_settings_button").click();
            controller.view.mapEditor.playerCount.buttons[1].click();
            document.getElementById("map_sheet_done").click();`);
        assert.equal(await b.evaluate('document.querySelectorAll("#map_editor_board .pawn").length'), 4);
        assert.equal(await b.evaluate('document.getElementById("map_check").textContent'), "Ready to play");
        await b.evaluate(`(() => {
            const editor = controller.view.mapEditor;
            editor.name.value = "Crossing";
            editor.stepSize("height", -1);
            editor.stepSize("width", 1);
            for (const [tool, row, col] of [["barriers", 6, 8], ["barriers", 8, 10], ["barriers", 10, 8],
                ["fence", 9, 4], ["fence", 4, 13]]) {
                editor.selectTool(tool);
                editor.stroke = {last: null};
                editor.editBoard({slot: editor.board.rows[row].cells[col]});
            }
            editor.stroke = null;
            editor.seatPicker.buttons[1].click();
            editor.stroke = {last: null};
            editor.editBoard({slot: editor.board.rows[8].cells[2]});
            editor.stroke = null;
            document.getElementById("map_save").click();
            document.querySelector('button[aria-label="Play Crossing"]').click();
        })()`);
        assert.equal(await b.evaluate("controller.view.setupType"), "local-four");
        assert.deepEqual(await b.evaluate('[...document.querySelectorAll("#map_slider button:not([hidden])")].map(el => el.textContent)'),
            ["Standard", "Center", "Escape"]);
        assert.equal(await b.evaluate('document.getElementById("ng_hill_setting").hidden'), true);
        assert.equal(await b.evaluate('document.getElementById("ng_seat_goal")'), null);
        assert.equal(await b.evaluate('getComputedStyle(document.getElementById("set_head")).display'), "none");
        assert.deepEqual(await b.evaluate('[...document.querySelectorAll(".ng_seat")].map(el => el.querySelector("span").textContent)'),
            ["White", "Green", "Black", "Blue"]);
        assert.equal(await b.evaluate("controller.view.fourMap.left[1]"), 1);
        assert.ok(await b.evaluate('document.getElementById("ng_four_bots").hidden'));
        await b.evaluate(`controller.view.seatTracks[1].buttons[0].click();`);
        assert.deepEqual(await b.evaluate("controller.view.fourSeatBots()"), [3]);
        await b.evaluate(`controller.view.seatTracks[1].buttons[1].click();`);
        // Built-in 4-player modes: Standard, Center, Escape with Size and Fences rows (Custom stays 2-player).
        await b.evaluate(`controller.view.mapEditor.slider.pick(0)`);
        assert.equal(await b.evaluate("controller.view.fourMap"), null);
        assert.deepEqual(await b.evaluate('[document.getElementById("ng_size_w").value, document.getElementById("ng_size_h").value, document.getElementById("ng_fences_w").value]'),
            ["9", "9", "5"]);
        await b.evaluate(`controller.view.mapEditor.setSize("w", 13)`);
        assert.deepEqual(await b.evaluate('[document.getElementById("ng_size_w").value, document.getElementById("ng_fences_w").value]'), ["13", "8"]);
        await b.evaluate(`controller.view.mapEditor.setSize("w", 9)`);
        assert.equal(await b.evaluate('document.getElementById("ng_fences_w").value'), "5");
        await fit("#board_table, #play_local, #ng_seat_list, #map_slider", 393, 624);

        await b.evaluate(`controller.view.mapEditor.slider.pick(1)`);
        assert.equal(await b.evaluate('document.getElementById("board_table").rows[8].cells[8].dataset.fourGoals'), "0123");
        await fit("#board_table, #play_local, #ng_seat_list, #map_slider", 393, 624);

        await b.evaluate(`controller.view.mapEditor.slider.pick(2)`);
        assert.deepEqual(await b.evaluate('[document.getElementById("ng_size_w").value, document.getElementById("ng_size_h").value, document.getElementById("ng_fences_w").value]'),
            ["12", "12", "7"]);
        assert.equal(await b.evaluate('document.getElementById("board_table").rows[0].cells[0].dataset.fourGoals'), "0123");
        await fit("#board_table, #play_local, #ng_seat_list, #map_slider", 393, 624);
        await b.evaluate(`document.getElementById("play_local").click()`);
        assert.deepEqual(await b.evaluate('[controller.game.size, controller.game.width, controller.game.board.pawns.map(p => [p.position.row, p.position.col])]'),
            [12, 12, [[6, 6], [6, 5], [5, 5], [5, 6]]]);
        await b.evaluate(`controller.doMove([[7, 6], null, null])`);
        for (let i = 0; i < 50 && await b.evaluate("controller.game.turn < 2"); i++) await sleep(100);
        assert.equal(await b.evaluate("controller.game.turn"), 2);
        await b.evaluate(`controller.abort()`);

        // Switching back to 2-player restores Custom and 2-player fences.
        await b.evaluate(`controller.view.selectGameType("bot")`);
        assert.deepEqual(await b.evaluate('[...document.querySelectorAll("#map_slider button:not([hidden])")].map(el => el.textContent)'),
            ["Standard", "Center", "Escape", "Custom"]);
        assert.deepEqual(await b.evaluate('[document.getElementById("ng_fences_w").value, document.getElementById("ng_fences_b").value]'), ["10", "10"]);

        // Re-open custom Crossing map from Maps page and verify fit + play.
        await b.evaluate(`document.querySelector('[data-go="maps"]').click();
            document.querySelector('button[aria-label="Play Crossing"]').click();`);
        await fit("#board_table, #play_local, #ng_seat_list, #map_slider", 393, 624);
        await viewport(393, 852);
        await capture("setup-phone");
        await viewport(1440, 900);
        await fit("#board_table, #play_local, #ng_seat_list, #map_slider", 1440, 900);
        await capture("setup-desktop");
        await viewport(393, 700);
        await b.evaluate(`document.getElementById("play_local").click();`);
        const turnRow = '[...document.querySelectorAll(".four_seat_list .player_row.top .player_name")].map(el => el.textContent)';
        assert.deepEqual(await b.evaluate(turnRow), ["White", "Bot", "Black", "Bot"]);
        assert.deepEqual(await b.evaluate("[controller.game.size, controller.game.width, controller.game.mapFences.length]"), [8, 10, 2]);
        assert.ok(await b.evaluate('!document.getElementById("four_odds").hidden'));
        const percent = id => b.evaluate(`Number(document.getElementById("${id}").textContent.match(/\\d+/)[0])`);
        assert.equal(await percent("players_chance") + await percent("win_chance"), 100);

        await b.evaluate("controller.doMove([[6, 5], null, null])");
        for (let i = 0; i < 50 && await b.evaluate("controller.game.turn < 2"); i++) await sleep(100);
        assert.equal(await b.evaluate("controller.game.turn"), 2);
        assert.ok(await b.evaluate("controller.recorder.rec.moves[1].stats.teamChance >= 0"));
        await fit(".player_row.top, #board_table, #four_odds, .controls", 393, 624);
        await viewport(393, 852);
        await capture("game-phone");
        await viewport(1440, 900);
        await fit(".player_row.top, #board_table, #four_odds, .main_row", 1440, 900);
        await capture("game-desktop");
        assert.equal(await b.evaluate("window.pageError ?? null"), null);

        await load(b, base + "?labs=0");
        assert.equal(await b.evaluate("controller.game"), null);
        await b.evaluate(`document.querySelector('[data-go="maps"]').click();`);
        assert.equal(await b.evaluate('!!document.querySelector(\'button[aria-label="Play Crossing"]\')'), false);
        assert.ok(await b.evaluate("controller.view.mapEditor.saved.some(item => item.map.players === 4)"));
        await load(b, base + "?labs=1");
        assert.equal(await b.evaluate("controller.game.turn"), 2);
        assert.ok(await b.evaluate("!GameRecorder.sharing()"));
    } finally {
        if (b) await b.close();
        server.close();
    }
});

test("Labs four-player goal squares tint, split across 2/3/4 seats, and stay readable on every theme",
    {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve();
    let b;
    try {
        b = await browser();
        const base = `http://127.0.0.1:${server.address().port}/index.html`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        const viewport = async (width, height) => {
            const mobile = width < 600;
            await b.send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile});
            await b.send("Emulation.setTouchEmulationEnabled", {enabled: mobile});
            await b.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
        };
        const capture = async name => {
            if (!process.env.QUORIDOR_FOUR_GOALS_SCREENS) return;
            const dir = path.join(__dirname, "../docs/screens/four-goals");
            fs.mkdirSync(dir, {recursive: true});
            const {data} = await b.send("Page.captureScreenshot", {format: "png"});
            fs.writeFileSync(path.join(dir, name + ".png"), Buffer.from(data, "base64"));
        };

        await viewport(1280, 800);
        await load(b, base + "?labs=1");
        await b.evaluate(`GameRecorder.setSharing(false); document.getElementById("welcome_close").click();`);

        // Verify all 5 presets plus Stone board using Customize's exact readability math on Chrome-resolved colors.
        const themeCheck = await b.evaluate(`(() => {
            const toHex = cssColor => {
                const canvas = document.createElement("canvas");
                canvas.width = canvas.height = 1;
                const ctx = canvas.getContext("2d");
                ctx.fillStyle = cssColor;
                ctx.fillRect(0, 0, 1, 1);
                const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
                return "#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join("");
            };
            const probe = document.createElement("span");
            probe.style.display = "none";
            document.querySelector(".app").appendChild(probe);  // the tints are set on .app (1.0.36)
            const read = prop => {
                probe.style.backgroundColor = "var(--" + prop + ")";
                return toHex(getComputedStyle(probe).backgroundColor);
            };
            const looks = [
                ...Customize.PRESETS.map(p => ({name: p.name, look: p.look})),
                {name: "Stone dark", look: {theme: "dark", pieceStyle: "raised", board: "stone", pieces: "ivory", goals: "honey", fences: "amber", accent: "amber"}},
                {name: "Stone light", look: {theme: "light", pieceStyle: "outlined", board: "stone", pieces: "ink", goals: "cream", fences: "terracotta", accent: "ink"}},
            ];
            const failures = [];
            const root = document.documentElement;
            for (const {name, look} of looks) {
                for (const k of Customize.LOOK_KEYS) root.dataset[k] = look[k];
                const cell = read("cell"), pl = read("pawn-light"), pd = read("pawn-dark");
                const ring = read("pawn-ring"), outlined = look.pieceStyle === "outlined";
                const goals = [0, 1, 2, 3].map(i => read("four-goal-" + i));
                // White's and Black's goals are the 2-player goal tints (1.0.36), which Customize already checks, so only
                // Green's and Blue's are checked here, against the square, the pawns and every other seat's tint.
                goals.forEach((g, i) => {
                    if (i === 0 || i === 2) return;
                    const d = Customize.distance(g, cell);
                    if (d < 40) failures.push(name + " g" + i + " dist=" + d.toFixed(1));
                    const cL = outlined ? Customize.contrast(ring, g) : Customize.contrast(pl, g);
                    if (cL < (outlined ? 3 : 1.2)) failures.push(name + " g" + i + " light=" + cL.toFixed(2));
                    const cD = Customize.contrast(pd, g);
                    if (cD < 2) failures.push(name + " g" + i + " dark=" + cD.toFixed(2));
                });
                for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
                    if (i === 0 && j === 2) continue;
                    const d = Customize.distance(goals[i], goals[j]);
                    if (d < 40) failures.push(name + " pair " + i + j + "=" + d.toFixed(1));
                }
            }
            probe.remove();
            return failures;
        })()`);
        assert.deepEqual(themeCheck, [], "all themes pass 4-player goal readability: " + themeCheck.join(", "));

        // Standard 4-player game on Card table (Felt): solid edges, mitered diagonal corners, win % visible.
        await b.evaluate(`(() => {
            const c = controller.view.customize;
            c.applyPreset(Customize.PRESETS.find(p => p.key === "cardtable"));
            controller.view.selectGameType("local-four");
            controller.view.mapEditor.slider.pick(0);
            document.getElementById("play_local").click();
        })()`);
        const std = await b.evaluate(`(() => {
            const t = document.getElementById("board_table");
            const info = (r, c) => {
                const td = t.rows[r * 2].cells[c * 2], s = getComputedStyle(td);
                return {code: td.dataset.fourGoals || "", bg: s.backgroundColor, img: s.backgroundImage, shadow: s.boxShadow};
            };
            return {
                fourGoals: t.classList.contains("four_goals"),
                plain: info(4, 4), top: info(0, 4), right: info(4, 8), bottom: info(8, 4), left: info(4, 0),
                tl: info(0, 0), tr: info(0, 8), br: info(8, 8), bl: info(8, 0),
                odds: document.getElementById("win_chance").textContent,
                oddsHidden: document.getElementById("four_odds").hidden,
            };
        })()`);
        assert.equal(std.fourGoals, true);
        assert.equal(std.oddsHidden, false);
        assert.match(std.odds, /^Bots \d+%$/);
        for (const [k, cell] of [["0", std.top], ["1", std.right], ["2", std.bottom], ["3", std.left]]) {
            assert.equal(cell.code, k);
            assert.notEqual(cell.bg, std.plain.bg);
            assert.equal(cell.img, "none");
            assert.equal(cell.shadow, "none");
        }
        for (const [k, cell] of [["03", std.tl], ["01", std.tr], ["12", std.br], ["23", std.bl]]) {
            assert.equal(cell.code, k);
            assert.match(cell.img, /^linear-gradient\(/);
        }
        await capture("standard-felt-desktop");
        await viewport(393, 700);
        await capture("standard-felt-phone");

        // Center (King of the Hill) on Walnut: 4-wedge conic gradient at center, win % visible.
        await viewport(1280, 800);
        await b.evaluate(`(() => {
            const c = controller.view.customize;
            c.applyPreset(Customize.PRESETS.find(p => p.key === "walnut"));
            controller.view.showNewGameBox();
            controller.view.selectGameType("local-four");
            controller.view.mapEditor.slider.pick(1);
            document.getElementById("play_local").click();
        })()`);
        const hill = await b.evaluate(`(() => {
            const td = document.getElementById("board_table").rows[8].cells[8], s = getComputedStyle(td);
            return {code: td.dataset.fourGoals, img: s.backgroundImage, outline: s.outlineStyle,
                odds: document.getElementById("win_chance").textContent, oddsHidden: document.getElementById("four_odds").hidden};
        })()`);
        assert.equal(hill.code, "0123");
        assert.match(hill.img, /^conic-gradient\(/);
        assert.equal(hill.outline, "none");
        assert.equal(hill.oddsHidden, false);
        assert.match(hill.odds, /^Bots \d+%$/);
        await capture("hill-walnut-desktop");
        await viewport(393, 700);
        await capture("hill-walnut-phone");

        // Custom 4-player map with 1-, 2-, 3-, and 4-seat overlaps in editor preview and live game (Paper theme).
        await viewport(1280, 800);
        const editorCheck = await b.evaluate(`(() => {
            const c = controller.view.customize;
            c.applyPreset(Customize.PRESETS.find(p => p.key === "paper"));
            const map = QMaps.clean({
                name: "Shared goals", players: 4, size: 7,
                bottom: [6, 3], left: [3, 0], top: [0, 3], right: [3, 6],
                goals: {
                    bottom: [[0, 3], [0, 0], [2, 3], [3, 3]],
                    left: [[3, 6], [2, 3], [3, 3]],
                    top: [[6, 3], [2, 3], [3, 3]],
                    right: [[3, 0], [0, 0], [3, 3]],
                },
            });
            const ed = controller.view.mapEditor;
            ed.edit(null, map);
            const info = (r, c) => {
                const td = ed.board.rows[r * 2].cells[c * 2], s = getComputedStyle(td);
                return {code: td.dataset.fourGoals, img: s.backgroundImage};
            };
            const thumb = MapEditor.thumbnail(map, 56);
            const visibleTools = [...document.querySelectorAll("#map_tools button")]
                .filter(btn => getComputedStyle(btn).display !== "none").map(btn => btn.dataset.tool);
            const hiddenToolsNone = [...document.querySelectorAll("#map_tools button[hidden]")]
                .every(btn => getComputedStyle(btn).display === "none");
            return {
                fourGoals: ed.board.classList.contains("four_goals"),
                one: info(0, 3), two: info(0, 0), three: info(2, 3), four: info(3, 3),
                thumbOk: thumb.width > 0 && thumb.height > 0,
                visibleTools, hiddenToolsNone,
            };
        })()`);
        assert.equal(editorCheck.fourGoals, true);
        assert.equal(editorCheck.thumbOk, true);
        assert.equal(editorCheck.hiddenToolsNone, true);
        assert.deepEqual(editorCheck.visibleTools, ["fence", "barriers", "seat-start", "seat-goals", "erase"]);
        assert.equal(editorCheck.one.code, "0");
        assert.equal(editorCheck.one.img, "none");
        assert.equal(editorCheck.two.code, "03");
        assert.match(editorCheck.two.img, /^linear-gradient\(/);
        assert.equal(editorCheck.three.code, "012");
        assert.match(editorCheck.three.img, /^conic-gradient\(/);
        assert.equal(editorCheck.four.code, "0123");
        assert.match(editorCheck.four.img, /^conic-gradient\(/);
        await capture("editor-paper-desktop");
        await viewport(393, 700);
        await capture("editor-paper-phone");

        // Outside Labs (?labs=0), 4-player goals are tinted the same way (1.0.36), and the hill is split four ways.
        await load(b, base + "?labs=0");
        await b.evaluate(`GameRecorder.setSharing(false);
            controller.view.selectGameType("local-four");
            document.getElementById("ng_hill").checked = true;
            document.getElementById("ng_hill").dispatchEvent(new Event("change"));
            document.getElementById("play_local").click();`);
        const pub = await b.evaluate(`(() => {
            const t = document.getElementById("board_table"), td = t.rows[8].cells[8];
            return {fourGoals: t.classList.contains("four_goals"), code: td.dataset.fourGoals || "",
                center: td.classList.contains("goal_center")};
        })()`);
        assert.equal(pub.fourGoals, true);
        assert.equal(pub.code, "0123");
        assert.equal(pub.center, false);
    } finally {
        if (b) await b.close();
        server.close();
    }
});
