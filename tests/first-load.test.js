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
    const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
        "--no-first-run", "--window-size=1280,800", "about:blank"], {stdio: "ignore"});
    let port;
    for (let i = 0; i < 100 && !port; i++) {
        try { port = fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch (e) { await sleep(100); }
    }
    let page;
    for (let i = 0; i < 50 && !page; i++) {
        try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === "page"); } catch (e) { /* not up */ }
        if (!page) await sleep(100);
    }
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise(r => ws.addEventListener("open", r));
    const pending = new Map();
    let next = 1;
    ws.addEventListener("message", e => {
        const m = JSON.parse(e.data);
        if (m.id && pending.has(m.id)) {
            const p = pending.get(m.id);
            pending.delete(m.id);
            m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
        }
    });
    const send = (method, params = {}) => new Promise((res, rej) => {
        const id = next++;
        pending.set(id, {res, rej});
        ws.send(JSON.stringify({id, method, params}));
    });
    const evaluate = async expr => (await send("Runtime.evaluate", {expression: expr, awaitPromise: true, returnByValue: true})).result.value;
    const close = async () => {
        ws.close();
        chrome.kill();
        for (let i = 0; i < 20; i++) {
            try { fs.rmSync(profile, {recursive: true, force: true}); break; } catch (e) { await sleep(200); }
        }
    };
    return {send, evaluate, close};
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

test("a first visit starts on the classic game, and a returning player keeps their choices", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const server = await serve(), b = await browser();
    try {
        const base = `http://127.0.0.1:${server.address().port}/`;
        await b.send("Network.enable");
        await b.send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*"]});
        await b.send("Network.setBypassServiceWorker", {bypass: true});
        const load = async url => {
            await b.send("Page.navigate", {url});
            for (let i = 0; i < 100; i++) {
                if (await b.evaluate(`typeof controller !== "undefined" && !!controller.view?.mapEditor && document.readyState === "complete"`).catch(() => false)) return;
                await sleep(150);
            }
            throw new Error("the page did not load");
        };
        await load(base);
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
        await load(base + "?again");
        const back = await b.evaluate(STATE);
        assert.equal(back.choice, "mode-center");
        assert.deepEqual(back.fences, {human: 6, bot: 8});
        assert.equal(back.headStart, -2);
        assert.equal(back.competitive, true);
        assert.equal(back.level, "good_level", "a saved level still wins");
        assert.deepEqual(back.shown, ["11", "11", "6", "8", "Black +2"]);
        assert.equal(back.look, "Paper", "a returning player keeps their theme");
    } finally {
        await b.close();
        server.close();
    }
});
