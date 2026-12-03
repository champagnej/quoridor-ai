"use strict";
/*
* Tune the shipped net on one map, from both sides. Run from the repo root:
*   node harness/learn-map.js --map "Two lanes" --seconds 90 --threads 16 --out train/map-two-lanes.json
*/
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { parseArgs } = require("util");

const SHIPPED = path.join(__dirname, "..", "train", "both-zw0.5.json");

function run(program, args, env = process.env) {
    const p = spawnSync(program, args, {env, stdio: "inherit"});
    if (p.error) throw p.error;
    if (p.status !== 0) throw new Error(`${program} ${args[0]} exited with ${p.signal || p.status}`);
}

function main() {
    // A small search gives visit targets while leaving time to finish more games.
    const { values: a } = parseArgs({options: {
        map: {type: "string"}, out: {type: "string"}, seconds: {type: "string", default: "90"},
        threads: {type: "string", default: "16"}, sims: {type: "string", default: "800"},  // 96 echoed the net back to itself; 800 still makes ~1,500 games in 90 s on 16 threads
        epochs: {type: "string", default: "3"},
    }});
    if (!a.map || !a.out) throw new Error("Pass --map and --out");
    if (!Number.isSafeInteger(+a.epochs) || +a.epochs < 1) throw new Error("Epochs must be a positive integer");
    const out = path.resolve(a.out);
    if (out === SHIPPED) throw new Error("Choose an output path other than the shipped net");
    fs.accessSync(SHIPPED, fs.constants.R_OK);
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    fs.mkdirSync(path.dirname(out), {recursive: true});
    const tmp = fs.mkdtempSync(path.join(path.dirname(out), ".learn-map-"));
    const raw = path.join(tmp, "selfplay.bin"), fp = path.join(tmp, "fence-potential.bin");
    const sizes = path.join(tmp, "game-sizes.json"), weights = path.join(tmp, "weights.json");
    const t0 = performance.now();
    try {
        console.log(`Learning ${a.map}: ${a.seconds} s, ${a.threads} threads, ${a.sims} sims/move, ${a.epochs} epoch(s)`);
        run(process.execPath, [path.join(__dirname, "selfplay.js"), "--map", a.map, "--both-sides",
            "--seconds", a.seconds, "--threads", a.threads, "--sims", a.sims, "--out", raw, "--game-sizes", sizes]);
        const selfplaySeconds = (performance.now() - t0) / 1000;
        const counts = JSON.parse(fs.readFileSync(sizes, "utf8"));
        if (counts.filter(n => n > 0).length < 2) throw new Error("Self-play needs at least two games with records");
        run(process.execPath, [path.join(__dirname, "fence-potential.js"), raw, fp]);
        run(process.env.PYTHON || "python", [path.join(__dirname, "train-fp.py"), "--data", raw, "--fp", fp,
            "--feat", "both", "--init", SHIPPED, "--no-mirror", "--game-sizes", sizes, "--epochs", a.epochs,
            "--lr", "0.0002", "--batch", "256", "--zw", "0.5", "--out", weights],
        {...process.env, OMP_NUM_THREADS: "1", MKL_NUM_THREADS: "1", PYTHONDONTWRITEBYTECODE: "1"});
        const net = JSON.parse(fs.readFileSync(weights, "utf8"));
        const { seconds: fineTuneSeconds, val_before: before, val: [after] } = net.meta;
        const records = counts.reduce((a, b) => a + b, 0);
        net.meta.learn_map = {map: a.map, games: counts.length, records, selfplaySeconds, fineTuneSeconds,
            learnSeconds: (performance.now() - t0) / 1000, before, after};
        delete net.meta.data;  // The training files are temporary.
        fs.writeFileSync(weights, JSON.stringify(net));
        fs.renameSync(weights, out);
        console.log(`Learned ${a.map}: ${counts.length} games, ${records} records, ${selfplaySeconds.toFixed(2)} s self-play, ` +
            `${fineTuneSeconds.toFixed(2)} s fine-tune, held-out loss ${before.toFixed(4)} -> ${after.toFixed(4)}`);
    } finally {
        for (const file of [raw, fp, sizes, weights]) if (fs.existsSync(file)) fs.unlinkSync(file);
        fs.rmdirSync(tmp);
    }
}

if (require.main === module) main();
