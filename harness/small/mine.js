"use strict";
/*
 * Feeds layout lines to a few Solver.cs processes until the time is up. Safe to rerun: finished lines are listed in
 * <out>.done and skipped, and candidates are appended.
 *
 *   node harness/small/mine.js small.exe layouts.txt out.jsonl minutes [workers]
 */
const fs = require("node:fs");
const {spawn} = require("node:child_process");
const readline = require("node:readline");
const {lowPriority} = require("./common.js");

lowPriority();
const [exe, frames, out, minutes, workers = "3"] = process.argv.slice(2);
const doneFile = out + ".done", logFile = out + ".log";
const done = new Set(fs.existsSync(doneFile) ? fs.readFileSync(doneFile, "utf8").split("\n") : []);
const deadline = Date.now() + minutes * 60000;
let queue = [], queued = new Set(), solved = 0, candidates = 0;

// The layout generator may still be writing the file, so it is read again when the queue runs dry.
function nextLine() {
    if (!queue.length && fs.existsSync(frames)) {
        const text = fs.readFileSync(frames, "utf8");
        queue = text.slice(0, text.lastIndexOf("\n") + 1).split("\n").filter(l => l && !done.has(l) && !queued.has(l));
    }
    const line = queue.shift();
    if (line) queued.add(line);
    return line;
}

function worker() {
    return new Promise(resolve => {
        const child = spawn(exe, [], {stdio: ["pipe", "pipe", "pipe"]});
        let current = null, waits = 0;
        const feed = () => {
            current = Date.now() < deadline ? nextLine() : undefined;
            if (current) child.stdin.write(current + "\n");
            else if (Date.now() < deadline && waits++ < 60) setTimeout(feed, 5000);
            else child.stdin.end();
        };
        readline.createInterface({input: child.stdout}).on("line", line => {
            candidates++;
            fs.appendFileSync(out, line + "\n");
        });
        readline.createInterface({input: child.stderr}).on("line", line => {
            fs.appendFileSync(logFile, line + "\n");
            if (!current) return;
            solved++;
            done.add(current);
            fs.appendFileSync(doneFile, current + "\n");
            waits = 0;
            feed();
        });
        child.on("exit", code => {
            // A crash (out of memory on a big layout) loses only that line.
            if (code && current) {
                fs.appendFileSync(doneFile, current + "\n");
                done.add(current);
                fs.appendFileSync(logFile, `crash ${code}: ${current}\n`);
                if (Date.now() < deadline) return resolve(worker());
            }
            resolve();
        });
        feed();
    });
}

Promise.all(Array.from({length: +workers}, worker)).then(() =>
    console.log(`layouts solved ${solved}, candidates ${candidates}, left ${queue.length}`));
