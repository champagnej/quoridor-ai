"use strict";
// Each game saves BOT_VERSION (recorder.js) so tuning knows which bot played it (his ask, 2026-12-04).
const test = require("node:test"), assert = require("node:assert/strict");
const {current, botVersion} = require("../harness/bot-versions.js"), saved = require("../harness/bot-versions.json");

test("BOT_VERSION changes whenever the bot code does", () => {
    assert.equal(current(), saved.current.hash,
        "The bot files changed. Set BOT_VERSION in src/js/recorder.js to this release's app version, then run " +
        "node harness/bot-versions.js");
    assert.equal(botVersion(), saved.current.version, "run node harness/bot-versions.js after changing BOT_VERSION");
});
