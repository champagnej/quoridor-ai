"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadView() {
    const context = vm.createContext({
        window: {}, document: {}, location: {search: ""}, URLSearchParams
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../src/js/view.js"), "utf8"), context);
    return vm.runInContext("View", context);
}

function makeBoard(size, width = size) {
    const makeClassList = () => {
        const set = new Set();
        return {
            add: (...names) => names.forEach(n => set.add(n)),
            remove: (...names) => names.forEach(n => set.delete(n)),
            toggle: (name, force) => {
                const on = force === undefined ? !set.has(name) : !!force;
                if (on) set.add(name);
                else set.delete(name);
                return on;
            },
            contains: name => set.has(name),
            values: () => [...set].sort(),
        };
    };
    const cells = [];
    const rows = Array.from({length: size * 2 - 1}, () => ({
        cells: Array.from({length: width * 2 - 1}, () => {
            const cell = {classList: makeClassList(), dataset: {}};
            cells.push(cell);
            return cell;
        })
    }));
    return {
        rows,
        classList: makeClassList(),
        querySelectorAll() {
            return cells.filter(cell =>
                cell.dataset.fourGoals !== undefined ||
                ["goal0", "goal1", "goal2", "goal3", "goal_center"].some(cls => cell.classList.contains(cls)));
        }
    };
}

test("markFourGoals sets sorted seat overlap codes for 1, 2, 3 and 4 seats in Labs mode", () => {
    const View = loadView();
    const table = makeBoard(5, 5);
    const goals = [
        [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [2, 2], [1, 0], [1, 1], [1, 2]], // seat 0
        [[0, 1], [0, 4], [1, 0], [1, 1], [1, 3], [2, 2], [3, 0], [3, 1]],         // seat 1
        [[0, 2], [1, 0], [1, 2], [1, 3], [2, 2], [3, 0], [3, 2], [4, 0]],         // seat 2
        [[0, 3], [1, 1], [1, 2], [1, 3], [2, 2], [3, 1], [3, 2], [4, 1]],         // seat 3
    ];
    View.markFourGoals(table, goals, false, true);
    assert.equal(table.classList.contains("four_goals"), true);
    const at = (r, c) => table.rows[r * 2].cells[c * 2];

    // Singletons
    assert.equal(at(0, 0).dataset.fourGoals, "0");
    assert.equal(at(4, 0).dataset.fourGoals, "2");
    assert.equal(at(4, 1).dataset.fourGoals, "3");
    // All 6 two-seat pairs
    assert.equal(at(0, 1).dataset.fourGoals, "01");
    assert.equal(at(0, 2).dataset.fourGoals, "02");
    assert.equal(at(0, 3).dataset.fourGoals, "03");
    assert.equal(at(3, 0).dataset.fourGoals, "12");
    assert.equal(at(3, 1).dataset.fourGoals, "13");
    assert.equal(at(3, 2).dataset.fourGoals, "23");
    // All 4 three-seat triples
    assert.equal(at(1, 0).dataset.fourGoals, "012");
    assert.equal(at(1, 1).dataset.fourGoals, "013");
    assert.equal(at(1, 2).dataset.fourGoals, "023");
    assert.equal(at(1, 3).dataset.fourGoals, "123");
    // Four-seat overlap
    assert.equal(at(2, 2).dataset.fourGoals, "0123");

    // King of the Hill in Labs gets all four wedges, not the old outline class
    View.markFourGoals(table, [[[2, 2]], [[2, 2]], [[2, 2]], [[2, 2]]], true, true);
    assert.equal(table.classList.contains("four_goals"), true);
    assert.equal(at(2, 2).dataset.fourGoals, "0123");
    assert.equal(at(2, 2).classList.contains("goal_center"), false);
    assert.equal(at(0, 0).dataset.fourGoals, undefined);

    // Clearing for a two-player board removes all four-player goal state
    View.markFourGoals(table, []);
    assert.equal(table.classList.contains("four_goals"), false);
    assert.equal(at(2, 2).dataset.fourGoals, undefined);
    assert.deepEqual(at(2, 2).classList.values(), []);
});

test("markFourGoals tints goal squares with Labs off too, and leaves no edge-line classes", () => {
    // Since 1.0.36 every four-player board tints its goals like 2 players (his ask, 2026-12-07), Labs or not.
    const View = loadView();
    const table = makeBoard(5, 5);
    const at = (r, c) => table.rows[r * 2].cells[c * 2];
    View.markFourGoals(table, [[[0, 0]], [[0, 4]], [[4, 0]], [[0, 0]]]);
    assert.equal(table.classList.contains("four_goals"), true);
    assert.equal(at(0, 0).dataset.fourGoals, "03");
    assert.deepEqual(at(0, 0).classList.values(), []);
    View.markFourGoals(table, [[[2, 2]], [[2, 2]], [[2, 2]], [[2, 2]]]);
    assert.equal(at(2, 2).dataset.fourGoals, "0123");
    assert.equal(at(0, 0).dataset.fourGoals, undefined);
});

test("style.css defines solid, diagonal linear-gradient, and 3/4-wedge conic-gradient rules for all 15 overlaps", () => {
    const css = fs.readFileSync(path.join(__dirname, "../src/style.css"), "utf8");
    const singles = ["0", "1", "2", "3"];
    const pairs = ["01", "02", "03", "12", "13", "23"];
    const triples = ["012", "013", "023", "123"];

    for (const code of singles) {
        assert.match(css, new RegExp(`data-four-goals="${code}"[^\\n]*background:\\s*var\\(--(?:four-goal-|g)${code}\\)`));
    }
    for (const code of pairs) {
        assert.match(css, new RegExp(`data-four-goals="${code}"[^\\n]*linear-gradient\\(`));
    }
    for (const code of triples) {
        assert.match(css, new RegExp(`data-four-goals="${code}"[^\\n]*conic-gradient\\([^\\n]*120deg[^\\n]*240deg`));
    }
    assert.match(css, /data-four-goals="0123"[^\n]*conic-gradient\([^\n]*90deg[^\n]*180deg[^\n]*270deg/);
});
