"use strict";
// Loads the untouched upstream game.js + ai.js (bench/original, copied from tag upstream-v0.3)
// in a private function scope. The browser scripts share their declarations just as
// on the page, without context-proxy lookups in every iteration of the rollout.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function loadOriginal({ quiet = true } = {}) {
  const dir = path.join(__dirname, "..", "bench", "original");
  const src =
    fs.readFileSync(path.join(dir, "game.js"), "utf8") + "\n" +
    fs.readFileSync(path.join(dir, "ai.js"), "utf8") +
    "\nreturn { Game, AI, PawnPosition };";
  const factory = vm.compileFunction(src, ["console", "Math", "Date"], { filename: "original.js" });
  return factory(quiet ? { log() {} } : console, Math, Date);
}

module.exports = { loadOriginal };
