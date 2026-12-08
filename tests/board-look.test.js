"use strict";
// Every board looks the same in every mode (his ask, 2026-12-07: "why are the board goal squares not consistent with
// the 2 player one? There's so many inconsistancies when you switch pages"). Real Chrome; skips without it.
const test = require("node:test");
const assert = require("node:assert/strict");
const {CHROME, openApp} = require("./chrome.js");

// Background of square (r, c) on the game board, as Chrome paints it.
const BG = `((r, c) => { const s = getComputedStyle(document.getElementById("board_table").rows[r * 2].cells[c * 2]);
    return s.backgroundImage !== "none" ? s.backgroundImage : s.backgroundColor; })`;

for (const theme of ["dark", "light"]) {
    test(`four-player goal squares use the 2-player goal tints, each seat in its color (${theme})`,
        {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
        const storage = {quoridorTheme: theme};
        const page = await openApp({storage});
        try {
            const two = await page.evaluate(`(async () => {
                controller.view.startNewGame(true, null, null, {type: "local-two"});
                await new Promise(r => setTimeout(r, 100));
                const bg = ${BG};
                return {whiteGoal: bg(0, 3), blackGoal: bg(8, 3), plain: bg(4, 3)};
            })()`);
            const four = await page.evaluate(`(async () => {
                controller.view.startNewGame(true, null, null, {type: "local-four"});
                await new Promise(r => setTimeout(r, 100));
                const bg = ${BG}, $ = id => document.getElementById(id);
                return {top: bg(0, 3), bottom: bg(8, 3), right: bg(3, 8), left: bg(3, 0), plain: bg(4, 3),
                    corners: [bg(0, 0), bg(0, 8), bg(8, 0), bg(8, 8)],
                    pips: [...document.querySelectorAll(".player_panel:not([hidden]) .wall_pips")].map(p => p.children.length),
                    cut: [...document.querySelectorAll(".player_panel:not([hidden]) .player_name")].filter(n => n.scrollWidth > n.clientWidth + 1).length};
            })()`);
            assert.equal(four.top, two.whiteGoal, "White's goal row is the same tint as in 2 players");
            assert.equal(four.bottom, two.blackGoal, "Black's goal row is the same tint as in 2 players");
            assert.equal(four.plain, two.plain, "plain squares match");
            for (const side of ["right", "left"]) {
                assert.notEqual(four[side], four.plain, side + " goal column is tinted");
                assert.doesNotMatch(four[side], /gradient/, side + " goal column is a solid tint");
            }
            assert.notEqual(four.right, four.left, "Green's and Blue's goals differ");
            for (const corner of four.corners) assert.match(corner, /linear-gradient/, "a corner shared by two goals is split");
            // Each triangle touches the edge of the seat whose goal it is: top-left is Blue (left edge) below White (top).
            assert.equal(four.corners[0], `linear-gradient(45deg, ${four.left} 50%, ${four.top} 50%)`,
                "top-left corner: Blue's half on the left edge, White's on the top edge");
            assert.equal(four.corners[3], `linear-gradient(45deg, ${four.bottom} 50%, ${four.right} 50%)`,
                "bottom-right corner: Black's half on the bottom edge, Green's on the right edge");
            assert.deepEqual(four.pips, [5, 5, 5, 5], "every seat shows its fence bars, like 2 players");
            assert.equal(four.cut, 0, "no seat name is cut off");
            const hill = await page.evaluate(`(async () => {
                controller.view.startNewGame(true, null, null, {type: "local-hill"});
                await new Promise(r => setTimeout(r, 100));
                const bg = ${BG};
                return {center: bg(4, 4), top: bg(0, 3)};
            })()`);
            assert.match(hill.center, /conic-gradient/, "the hill is split four ways, like 2-player Center splits two ways");
            assert.equal(hill.top, four.plain, "on the hill the edges are plain squares");
            const back = await page.evaluate(`(async () => {
                controller.view.startNewGame(true, null, null, {type: "local-two"});
                await new Promise(r => setTimeout(r, 100));
                return [document.querySelectorAll("#board_table [data-four-goals]").length, ${BG}(4, 0)];
            })()`);
            assert.deepEqual(back, [0, two.plain], "a 2-player game after a 4-player one has no four-player marks left");
        } finally {
            await page.close();
        }
    });
}

test("phone: four seats sit two by two above and below the board, with fence bars", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    const page = await openApp({width: 393, height: 852, mobile: true});
    try {
        const r = await page.evaluate(`(async () => {
            controller.view.startNewGame(true, null, null, {type: "local-four"});
            await new Promise(r => setTimeout(r, 100));
            const names = [...document.querySelectorAll(".player_panel:not([hidden]) .player_name")];
            return {cut: names.filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.textContent),
                rows: [...document.querySelectorAll(".player_row")].map(row => getComputedStyle(row).gridTemplateColumns.split(" ").length)};
        })()`);
        assert.deepEqual(r.cut, []);
        assert.deepEqual(r.rows, [2, 2]);
    } finally {
        await page.close();
    }
});

// Customize's bar for goal rows (customize.js readable: 40 apart) holds for Green's and Blue's goals on every board.
test("Green's and Blue's goal tints read on every board, dark and light", {skip: !CHROME && "no Chrome", timeout: 60000}, async () => {
    for (const theme of ["dark", "light"]) {
        const page = await openApp({storage: {quoridorTheme: theme}});
        try {
            const bad = await page.evaluate(`(() => {
                const app = document.querySelector(".app"), probe = document.createElement("i");
                app.appendChild(probe);
                const cv = document.createElement("canvas").getContext("2d", {willReadFrequently: true});
                const rgb = color => {
                    probe.style.background = color;
                    cv.fillStyle = "#000";
                    cv.fillStyle = getComputedStyle(probe).backgroundColor;
                    cv.fillRect(0, 0, 1, 1);
                    return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3);
                };
                const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
                const bad = [];
                for (const board of [null, "maple", "walnut", "paper", "slate", "felt", "stone"]) {
                    if (board) document.documentElement.dataset.board = board;
                    else delete document.documentElement.dataset.board;
                    const cell = rgb("var(--cell)"), green = rgb("var(--four-goal-1)"), blue = rgb("var(--four-goal-3)");
                    for (const [what, n] of [["green", d(green, cell)], ["blue", d(blue, cell)], ["green-blue", d(green, blue)]]) {
                        if (n < 40) bad.push((board || "default") + " " + what + " " + Math.round(n));
                    }
                }
                return bad;
            })()`);
            assert.deepEqual(bad, [], theme + ": tints closer than 40 to the square or to each other");
        } finally {
            await page.close();
        }
    }
});
