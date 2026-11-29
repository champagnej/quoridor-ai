"use strict";
// Loads the untouched upstream game.js + ai.js (bench/original, copied from tag upstream-v0.3)
// into a private VM context and returns {Game, AI, PawnPosition}. Upstream code is browser
// script style (globals), so it runs in a sandbox instead of being edited.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function loadOriginal({ quiet = true } = {}) {
  const dir = path.join(__dirname, "..", "bench", "original");
  const ctx = { console: quiet ? { log() {} } : console, Math, Date };
  vm.createContext(ctx);
  const src =
    fs.readFileSync(path.join(dir, "game.js"), "utf8") + "\n" +
    fs.readFileSync(path.join(dir, "ai.js"), "utf8") +
    "\nthis.Game = Game; this.AI = AI; this.PawnPosition = PawnPosition;";
  vm.runInContext(src, ctx, { filename: "original.js" });
  return { Game: ctx.Game, AI: ctx.AI, PawnPosition: ctx.PawnPosition };
}

module.exports = { loadOriginal };
