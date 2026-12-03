"use strict";
// Pack trained weights for the browser: node harness/export-web.js train/g1e-32.json
// Writes src/js/net-weights.js (self.QNetWeights, arrays as base64 float32) for the worker to importScripts.
const fs = require("fs");
const path = require("path");
const w = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const b64 = a => Buffer.from(new Float32Array(a).buffer).toString("base64");
const out = { h1: w.h1, h2: w.h2, ...(w.feat ? { feat: w.feat } : {}), W1: b64(w.W1), b1: b64(w.b1), W2: b64(w.W2), b2: b64(w.b2), W3: b64(w.W3), b3: w.b3,
    source: path.basename(process.argv[2]), meta: w.meta, check: w.check.slice(0, 3) };
const file = path.join(__dirname, "..", "src", "js", "net-weights.js");
fs.writeFileSync(file, `"use strict";\n// Learned evaluation weights (harness/train.py, packed by harness/export-web.js). Do not edit.\nself.QNetWeights = ${JSON.stringify(out)};\n`);
console.log("wrote", file, fs.statSync(file).size, "bytes");
