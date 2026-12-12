"use strict";
// Labs game screen (Astra UI review, 2026-12-11): a plain player row with a reserved win % slot, the race lead beside
// "Your turn", and the how-to-move hint gone after your first move. Without Labs the old screen stays. Real Chrome.
const test = require("node:test");
const assert = require("node:assert/strict");
const {CHROME, openApp, sleep} = require("./chrome.js");

const READ = `(() => { const $ = id => document.getElementById(id);
    return {hint: !$("first_hint").hidden, bot: $("bot_chance").textContent, you: $("win_chance").textContent,
        race: $("turn_race").textContent, turn: controller.game.pawnOfTurn.isHumanPlayer && controller.game.winner === null,
        name: document.querySelector(".player_panel.bottom .player_name").getBoundingClientRect().width}; })()`;
const STEP = `(() => { const g = controller.game, p = g.pawnOfTurn, d = g.distancesToGoal(p);
    controller.doMove([g.getArrOfValidNextPositionTuples().sort((a, b) => d[a[0]][a[1]] - d[b[0]][b[1]])[0], null, null]); })()`;

for (const labs of [true, false]) {
    test(`game screen ${labs ? "with" : "without"} Labs`, {skip: !CHROME && "no Chrome", timeout: 90000}, async () => {
        const page = await openApp({width: 393, height: 700, mobile: true, storage: labs ? {quoridorLabs: "1"} : {}});
        try {
            await page.evaluate(`controller.view.startNewGame(true, 100)`);
            await sleep(300);
            assert.equal((await page.evaluate(READ)).hint, true, "hint shows before the first move");
            await page.evaluate(STEP);
            let r;
            for (let i = 0; i < 80; i++) {
                await sleep(150);
                r = await page.evaluate(READ);
                if (r.turn) break;
            }
            if (labs) {
                assert.equal(r.hint, false, "hint goes away after the first move");
                // The slot is never empty: "…" until the bot's first estimate, then the two % add to 100.
                assert.match(r.you, /^(\d+%|…)$/);
                assert.match(r.bot, /^(\d+%|…)$/);
                if (r.you !== "…") assert.equal(Number.parseInt(r.you) + Number.parseInt(r.bot), 100);
                assert.ok(r.name >= 20, "your name keeps its room: " + r.name);
                assert.ok(r.race.startsWith(" · "), "race lead beside Your turn: " + JSON.stringify(r.race));
            } else {
                assert.equal(r.hint, true, "the normal app keeps its hint");
                assert.equal(r.bot, "");
                assert.equal(r.race, "");
            }
        } finally { await page.close(); }
    });
}
