// Run playout.js jobs, N at a time, with argument arrays (no shell quoting). Appends each result line to OUT.
// node runner.js <jobs.json> <out.jsonl> [N=3]
const {spawn} = require("child_process"), fs = require("fs"), path = require("path");
const [, , jobsFile, out, nArg] = process.argv, jobs = JSON.parse(fs.readFileSync(jobsFile, "utf8")), N = +(nArg || 3);
const W = process.env.W || "C:/Users/jasonnew/projects/quoridor-walk", S = path.dirname(jobsFile), LOW = "C:/Users/jasonnew/projects/quoridor-ai-ui/harness/advisor/low.js";
let next = 0, running = 0;
const start = () => {
    while (running < N && next < jobs.length) {
        const j = jobs[next++]; running++;
        const p = spawn("node", ["-r", LOW, path.join(S, "playout.js"), ...j.map(String)], {cwd: W});
        let buf = "";
        p.stdout.on("data", d => (buf += d));
        p.stderr.on("data", d => fs.appendFileSync(out + ".err", d));
        p.on("close", () => { if (buf.trim()) fs.appendFileSync(out, buf.trim() + "\n"); running--; start(); if (!running && next >= jobs.length) console.log("all done"); });
    }
};
start();
