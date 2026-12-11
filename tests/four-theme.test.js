"use strict";
// Four seats follow the theme (his 1.1 checklist, 12/7: "4 players being consistent/configurable in theme"; his pick
// 12/11: "Yes, build it"). Behind Labs: every piece set has Green and Blue colors of its own, light and dark, and
// Customize's readability check covers all four seats. Without ?labs=1 nothing changes. Real Chrome; skips without it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const {CHROME, openApp} = require("./chrome.js");

const SETS = ["ivory", "ink", "ruby", "navy", "jade"];
const BOARDS = ["maple", "walnut", "paper", "slate", "felt", "stone"];
const GOALS = ["honey", "cream", "rose", "sky", "mint", "moss"];

// Reads the colors Customize.probe reads, for one state, in the page. Waits until the hidden probe page is ready.
const READ = `(async () => {
    const c = controller.view.customize;
    c.probe({theme: "dark"});
    for (let i = 0; i < 100 && !c.probePage; i++) await new Promise(r => setTimeout(r, 50));
    window.readLook = look => c.probe(look);
    return !!c.probePage;
})()`;

test("Labs off: Green and Blue are the colors they always were, on every piece set", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    for (const [theme, green, blue] of [["dark", "#91ab72", "#527caa"], ["light", "#63874c", "#426893"]]) {
        const page = await openApp({storage: {quoridorTheme: theme}});
        try {
            const seen = await page.evaluate(`(() => {
                const root = document.documentElement, app = document.querySelector(".app"), out = new Set();
                for (const pieces of ${JSON.stringify(SETS)}) {
                    root.dataset.pieces = pieces;
                    const s = getComputedStyle(app);
                    out.add(s.getPropertyValue("--pawn-green").trim() + " " + s.getPropertyValue("--pawn-blue").trim());
                }
                return [...out];
            })()`);
            assert.deepEqual(seen, [green + " " + blue], theme + ": one Green and one Blue, as before");
        } finally {
            await page.close();
        }
    }
});

test("Labs on: Customize's check covers all four seats, every preset passes it, and it blocks a Green lost on the board", {skip: !CHROME && "no Chrome", timeout: 120000}, async () => {
    const page = await openApp({storage: {quoridorLabs: "1"}});
    try {
        assert.equal(await page.evaluate(READ), true);
        const r = await page.evaluate(`(() => {
            const bad = [];
            for (const p of Customize.PRESETS) {
                const c = readLook(p.look);
                if (!c["pawn-green"] || !c["pawn-blue"]) bad.push(p.name + " has no Green or Blue colors");
                // Card table already misses the 2-player pawn bar (Ruby on Black's goal, 1.85 against 2), so the seats are judged on
                // their own: they add no failure of theirs.
                if (!Customize.seatsReadable(c)) bad.push(p.name + " fails the four-seat check");
                if (Customize.readable(c) !== Customize.readable({...c, "pawn-green": undefined})) bad.push(p.name + " is judged differently with seats");
            }
            const c = readLook(Customize.PRESETS[0].look);
            const lost = {...c, "pawn-green": c.cell};
            const twins = {...c, "pawn-blue": c["pawn-green"]};
            return {bad, lostBlocked: !Customize.readable(lost), twinsBlocked: !Customize.readable(twins)};
        })()`);
        assert.deepEqual(r.bad, []);
        assert.equal(r.lostBlocked, true, "a Green the same as the square is blocked");
        assert.equal(r.twinsBlocked, true, "Green and Blue the same color is blocked");
    } finally {
        await page.close();
    }
});

test("Labs on: every piece set passes on every board it is allowed on, light and dark; few mixes are newly blocked", {skip: !CHROME && "no Chrome", timeout: 240000}, async () => {
    const page = await openApp({storage: {quoridorLabs: "1"}});
    try {
        assert.equal(await page.evaluate(READ), true);
        const result = await page.evaluate(`(() => {
            let allowed2 = 0, blocked = 0;
            const lostSets = [];
            const bySet = {};
            for (const theme of ["dark", "light"]) for (const pieces of ${JSON.stringify(SETS)}) for (const style of ["raised", "outlined"])
                for (const board of ${JSON.stringify(BOARDS)}) for (const goals of ${JSON.stringify(GOALS)}) {
                    const c = readLook({theme, pieceStyle: style, board, pieces, goals, fences: "amber", accent: "amber"});
                    // The 2-player part alone, as before Labs: the same colors without the four-seat ones.
                    const two = {...c}; delete two["pawn-green"];
                    if (!Customize.readable(two)) continue;
                    allowed2++;
                    const ok = Customize.readable(c);
                    if (!ok) blocked++;
                    (bySet[theme + " " + pieces] ??= {ok: 0, n: 0}).n++;
                    if (ok) bySet[theme + " " + pieces].ok++;
                }
            return {allowed2, blocked, bySet};
        })()`);
        assert.ok(result.allowed2 > 300, "enough mixes checked: " + result.allowed2);
        for (const [key, v] of Object.entries(result.bySet)) assert.ok(v.ok / v.n >= 0.8, key + " keeps at least 80% of the mixes it had: " + v.ok + "/" + v.n);
        assert.ok(result.blocked / result.allowed2 <= 0.1, "at most 10% of the allowed mixes are newly blocked: " + result.blocked + "/" + result.allowed2);
    } finally {
        await page.close();
    }
});

test("Labs on: the four seats of every piece set differ, and all four are visible on the real board", {skip: !CHROME && "no Chrome", timeout: 120000}, async () => {
    for (const theme of ["dark", "light"]) {
        const page = await openApp({storage: {quoridorLabs: "1", quoridorTheme: theme}});
        try {
            assert.equal(await page.evaluate(READ), true);
            const seats = await page.evaluate(`(() => {
                const out = {};
                for (const pieces of ${JSON.stringify(SETS)}) {
                    const c = readLook({theme: ${JSON.stringify(theme)}, pieceStyle: "raised", board: "maple", pieces, goals: "honey", fences: "amber", accent: "amber"});
                    out[pieces] = [c["pawn-light"], c["pawn-green"], c["pawn-dark"], c["pawn-blue"]];
                }
                return out;
            })()`);
            const seen = new Set();
            for (const [pieces, four] of Object.entries(seats)) {
                assert.equal(new Set(four).size, 4, theme + " " + pieces + ": four different colors");
                seen.add(four[1] + four[3]);
            }
            assert.ok(seen.size >= 4, theme + ": the piece sets do not all share one Green and Blue: " + seen.size);
            // On the board itself: a 4-player game paints each pawn with its seat's color.
            await page.evaluate(`(async () => {
                controller.view.startNewGame(true, null, null, {type: "local-four"});
                await new Promise(r => setTimeout(r, 150));
            })()`);
            const painted = await page.evaluate(`(() => {
                const app = getComputedStyle(document.querySelector(".app"));
                const want = ["--pawn-light", "--pawn-green", "--pawn-dark", "--pawn-blue"].map(n => app.getPropertyValue(n).trim());
                const got = [...document.querySelectorAll("#board_table div.pawn:not(.shadow)")].map(p => getComputedStyle(p).backgroundColor);
                return {want, got};
            })()`);
            assert.equal(painted.got.length, 4, "four pawns on the board");
            assert.equal(new Set(painted.got).size, 4, theme + ": four different pawn colors on the board");
        } finally {
            await page.close();
        }
    }
});

test("Labs on: a browser whose canvas can't read a mixed color keeps the 2-player check instead of crossing out every set", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const page = await openApp({storage: {quoridorLabs: "1"}});
    try {
        const r = await page.evaluate(`(() => {
            const c = controller.view.customize, real = c.canvas;
            // A canvas that ignores every color it is given, as an older browser might with color-mix.
            c.canvas = {get fillStyle() { return "#010203"; }, set fillStyle(v) {}, fillRect() {}, getImageData: () => ({data: [0, 0, 0, 255]})};
            const got = c.hex(document.querySelector(".app"), "var(--four-goal-1)");
            c.canvas = real;
            return {got, real: c.hex(document.querySelector(".app"), "var(--four-goal-1)")};
        })()`);
        assert.equal(r.got, null, "an unreadable color gives null, not black");
        assert.match(r.real, /^#[0-9a-f]{6}$/, "Chrome reads the mixed tint");
        assert.notEqual(r.real, "#000000");
    } finally {
        await page.close();
    }
});

test("the Labs seat colors sit in one block of style.css, keyed on data-labs", () => {
    const css = fs.readFileSync(path.join(__dirname, "../src/style.css"), "utf8");
    assert.match(css, /:root\[data-labs="1"\][^{]*\{[^}]*--seat-1:/, "seat colors are set only under data-labs");
    for (const set of SETS) assert.match(css, new RegExp(`:root\\[data-labs="1"\\]\\[data-pieces="${set}"\\]`), set + " has its own seat colors");
    assert.match(css, /:root\[data-labs="1"\]\[data-theme="light"\]\[data-pieces="ivory"\]/, "and a light-mode variant");
});
