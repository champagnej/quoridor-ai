"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { changelogEntries, changelogPage } = require("../harness/build-site.js");

const entries = changelogEntries(`# Changelog

## 1.1.10 (2026-12-07)
- **Latest fix.** Details that belong in Markdown.

## 1.1.2
- **Earlier fix.**

## 1.1.0 (2026-12-06)
- **Second full update.**
### What 1.1 adds
- **Map tools.** Edit any map.

## 1.0.10
- **Newer 1.0 patch.**

## 1.0.2
- **Older 1.0 patch.**

## 1.0.0 (2026-12-05)
- **First full release.**
### What 1.0 adds (summary through 0.17.0)
- **Map design.** Draw fences & barriers.
- **Game review.** Step through moves on the board
  and inspect the bot's choices.

## 0.17.0
- **New bot.**

## 0.11.0 to 0.11.2 (2026-12-01)
- **Phone search.**

## 0.9.1 and earlier
See the git history and the README.
`);

test("the public changelog folds the patches that led to each full update", () => {
    const html = changelogPage(entries, [
        { version: "1.1.10", path: "./" },
        { version: "1.1.0", path: "v/1.1.0/" },
        { version: "1.0.2", path: "v/1.0.2/" },
        { version: "0.17.0", path: "v/0.17.0/" },
        { version: "0.9.1", path: "v/0.9.1/" },
    ]);
    const since = html.slice(html.indexOf("<h2>Since 1.1</h2>"), html.indexOf('id="v1.1.0"'));
    assert.match(since, /v1\.1\.10[\s\S]*\(newest\)[\s\S]*Latest fix\.[\s\S]*v1\.1\.2[\s\S]*Earlier fix\./);
    assert.doesNotMatch(since, /<details|Details that belong in Markdown/);

    const [second, first] = [...html.matchAll(/<details><summary>All (\d+) changes in this update<\/summary>([\s\S]*?)<\/details>/g)];
    assert.equal((html.match(/<details\b/g) || []).length, 2);
    assert.equal(second[1], "2");
    assert.match(second[2], /v1\.0\.10[\s\S]*Newer 1\.0 patch\.[\s\S]*v1\.0\.2[\s\S]*href="v\/1\.0\.2\/">play it<\/a>[\s\S]*Older 1\.0 patch\./);
    assert.equal(first[1], "3");
    assert.match(first[2], /v0\.17\.0[\s\S]*href="v\/0\.17\.0\/">play it<\/a>[\s\S]*New bot\./);
    assert.match(first[2], /v0\.11\.0 to 0\.11\.2[\s\S]*Phone search\.[\s\S]*v0\.9\.1 and earlier[\s\S]*href="v\/0\.9\.1\/">play it<\/a>/);
    assert.match(html, /<strong>Map tools\.<\/strong> Edit any map\.<\/li><\/ul>\s*<details>/);
    assert.match(html, /<strong>Map design\.<\/strong> Draw fences &amp; barriers\.<\/li>/);
    assert.match(html, /<strong>Game review\.<\/strong> Step through moves on the board and inspect the bot's choices\.<\/li><\/ul>\s*<details>/);
});

test("the About version list keeps the original release headlines", () => {
    assert.deepEqual(entries.get("1.0.0").notes, ["First full release."]);
    assert.deepEqual(entries.get("1.1.0").notes, ["Second full update."]);
    assert.deepEqual(entries.get("1.1.10").notes, ["Latest fix."]);
});

test("a changelog without a full update leaves the version rows visible", () => {
    const html = changelogPage(changelogEntries("## 0.17.0\r\n- **New bot.**\r\n"), []);
    assert.match(html, /<h2>v0\.17\.0[\s\S]*New bot\./);
    assert.doesNotMatch(html, /Since |<details>/);
});
