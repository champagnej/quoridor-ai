"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../src/js/view.js"), "utf8");

function loadView(storage, isHoverPossible, maxTouchPoints) {
    const setting = {checked: true, parentElement: {hidden: true}};
    const bodyClasses = new Set();
    const context = vm.createContext({
        localStorage: {
            getItem: key => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, value)
        },
        navigator: {maxTouchPoints},
        document: {
            getElementById: () => setting,
            body: {classList: {toggle: (name, on) => on ? bodyClasses.add(name) : bodyClasses.delete(name)}}
        }
    });
    const View = vm.runInContext(source + "\nView", context);
    let canceled = 0;
    const view = Object.assign(Object.create(View.prototype), {
        isHoverPossible,
        pointerType: "touch",
        button: {cancel: {click() { canceled++; }}},
        showFirstHint() {}
    });
    view.initMoveConfirmation();
    return {view, setting, bodyClasses, canceled: () => canceled};
}

test("touch confirmation defaults on and restores both saved choices", () => {
    const storage = new Map();
    const {view, setting, bodyClasses, canceled} = loadView(storage, false, 1);
    assert.equal(setting.parentElement.hidden, false);
    assert.equal(setting.checked, true);
    assert.equal(view.instantMove, false);

    setting.checked = false;
    setting.onchange();
    assert.equal(canceled(), 1);
    assert.equal(view.instantMove, true);
    assert.equal(bodyClasses.has("no_move_confirm"), true);

    const reloaded = loadView(storage, false, 1);
    assert.equal(reloaded.setting.checked, false);
    assert.equal(reloaded.view.instantMove, true);
    assert.equal(reloaded.bodyClasses.has("no_move_confirm"), true);

    reloaded.setting.checked = true;
    reloaded.setting.onchange();
    assert.equal(loadView(storage, false, 1).view.instantMove, false);
});

test("hybrid devices confirm touch fences in tactics and still place mouse fences immediately", () => {
    const storage = new Map();
    const {view, setting} = loadView(storage, true, 1);
    assert.equal(setting.parentElement.hidden, false);
    view.tactics = {accepting: true};
    assert.equal(view.instantMove, false);
    view.pointerType = "mouse";
    assert.equal(view.instantMove, true);
    assert.equal(loadView(storage, true, 0).setting.parentElement.hidden, true);
});
