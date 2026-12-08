"use strict";
// Real headless Chrome for page tests: serves src/ on a free port (port 0) and talks over the DevTools pipe.
// Skipped on GitHub (CI=true), like first-load.test.js: real-Chrome tests flaked there. They run on this PC before releases.
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const {spawn} = require("child_process");

const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"]
    .find(p => fs.existsSync(p) && !process.env.CI);
const SRC = path.join(__dirname, "..", "src");
const TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
    ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json"};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function serve() {
    const server = http.createServer((req, res) => {
        const url = decodeURIComponent(req.url.split("?")[0]);
        const file = path.join(SRC, url === "/" ? "index.html" : url);
        if (!file.startsWith(SRC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
        res.writeHead(200, {"Content-Type": TYPES[path.extname(file)] || "application/octet-stream"});
        fs.createReadStream(file).pipe(res);
    });
    return new Promise(r => server.listen(0, "127.0.0.1", () => r(server)));
}

// Opens the app with the given viewport and saved storage; returns {evaluate, close}.
async function openApp({width = 1440, height = 900, mobile = false, storage = {}} = {}) {
    const server = await serve();
    const base = `http://127.0.0.1:${server.address().port}/`;
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "qpage-"));
    const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-pipe", "--user-data-dir=" + profile,
        "--no-first-run", "--disable-gpu", "about:blank"], {stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"]});
    const pending = new Map();
    let next = 1, sessionId, buffer = "";
    chrome.stdio[4].setEncoding("utf8").on("data", chunk => {
        buffer += chunk;
        for (let end; (end = buffer.indexOf("\0")) >= 0;) {
            const m = JSON.parse(buffer.slice(0, end));
            buffer = buffer.slice(end + 1);
            const p = pending.get(m.id);
            if (!p) continue;
            pending.delete(m.id);
            clearTimeout(p.timeout);
            m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
        }
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
        const id = next++;
        const timeout = setTimeout(() => { pending.delete(id); reject(new Error("Chrome did not respond to " + method)); }, 10000);
        pending.set(id, {resolve, reject, timeout});
        chrome.stdio[3].write(JSON.stringify({id, method, params, sessionId}) + "\0");
    });
    const evaluate = async expr => {
        const {result, exceptionDetails} = await send("Runtime.evaluate", {expression: expr, awaitPromise: true, returnByValue: true});
        if (exceptionDetails) throw new Error(result?.description || exceptionDetails.text);
        return result.value;
    };
    const close = async () => {
        chrome.kill();
        server.close();
        for (let i = 0; i < 20; i++) { try { fs.rmSync(profile, {recursive: true, force: true}); break; } catch { await sleep(200); } }
    };
    try {
        const {targetInfos} = await send("Target.getTargets");
        ({sessionId} = await send("Target.attachToTarget", {targetId: targetInfos.find(t => t.type === "page").targetId, flatten: true}));
        await send("Page.enable");
        await send("Network.enable");
        await send("Network.setBlockedURLs", {urls: ["*pages.dev*", "*github.io*", "*workers.dev*"]});
        await send("Network.setBypassServiceWorker", {bypass: true});
        await send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile});
        await send("Page.navigate", {url: base + "style.css"});
        await sleep(200);
        await evaluate(`localStorage.clear(); ${Object.entries(storage).map(([k, v]) =>
            `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("")} true`);
        await send("Page.navigate", {url: base});
        for (let i = 0; i < 60; i++) {
            if (await evaluate(`typeof controller !== "undefined" && !!controller.view?.mapEditor && document.readyState === "complete"`).catch(() => false)) {
                return {evaluate, close, send};
            }
            await sleep(150);
        }
        throw new Error("The page did not load");
    } catch (e) {
        await close();
        throw e;
    }
}

module.exports = {CHROME, openApp, sleep};
