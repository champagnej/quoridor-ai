"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

function setup(initial, maxLength = Infinity) {
    const storage = new Map([["quoridorGames", JSON.stringify(initial)], ["quoridorGuest", "a".repeat(20)]]);
    const requests = [];
    const ctx = vm.createContext({
        fetch: () => new Promise(resolve => requests.push(resolve)),
        localStorage: {
            getItem: key => storage.get(key) ?? null,
            setItem(key, value) {
                if (value.length > maxLength) throw Object.assign(new Error("full"), {name: "QuotaExceededError"});
                storage.set(key, value);
            }
        }
    });
    const GameRecorder = vm.runInContext(fs.readFileSync(require.resolve("../src/js/recorder.js"), "utf8") + "\nGameRecorder", ctx);
    const recorder = Object.assign(Object.create(GameRecorder.prototype), {rec: {id: "new", seq: 0, moves: []}});
    return {recorder, requests, saved: () => JSON.parse(storage.get("quoridorGames"))};
}

test("local saves keep more than 200 games", () => {
    const old = Object.fromEntries(Array.from({length: 201}, (_, id) => [id, {id, sent: false}]));
    const {recorder, saved} = setup(old);
    recorder.save();
    const {new: added, ...remaining} = saved();
    assert.deepEqual(remaining, old);
    assert.equal(added.id, "new");
});

test("under quota pressure only the oldest uploaded games make room for a save", () => {
    const old = {
        unsent: {started: "2026-12-01", sent: false},
        a: {started: "2026-12-06", sent: true, payload: "x".repeat(200)},
        z: {started: "2026-12-05", sent: true, payload: "x".repeat(200)}
    };
    const {recorder, saved} = setup(old, JSON.stringify(old).length);
    recorder.save();
    const {new: added, ...remaining} = saved();
    assert.deepEqual(remaining, {unsent: old.unsent, a: old.a});
    assert.equal(added.id, "new");
});

test("a save that still exceeds quota preserves all previously stored games", () => {
    for (const sent of [false, true]) {
        const old = {existing: {sent}};
        const {recorder, saved} = setup(old, JSON.stringify(old).length);
        assert.doesNotThrow(() => recorder.save());
        assert.deepEqual(saved(), old);
    }
});

test("an upload response cannot mark a newer local update as sent", async () => {
    const {recorder, requests, saved} = setup({});
    recorder.upload = true;
    recorder.base = "api/";
    recorder.save();
    recorder.rec.moves.push({move: [[7, 4], null, null]});
    recorder.save();
    requests[0]({ok: true});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(saved().new.sent, false);
    requests[1]({ok: true});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(saved().new.sent, true);
});
