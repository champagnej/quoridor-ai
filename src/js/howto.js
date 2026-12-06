"use strict";

// How to play (his ask, 2026-12-05: "can you have a page explaining the rules", "like a how to play", "possibly in
// about"). Each rule has a small board drawn here. The rules match the engine (game.js): a step is one square up, down,
// left or right; facing pawns jump straight over, and step to the side only when a fence, a blocked square or the edge
// is behind the other pawn; a fence is two squares long, can't overlap or cross another, and can't cut off anyone's
// last path to their goal.
// Two versions for him to pick from: "tab" (its own How to play tab in About, every rule on one page) and "deck"
// (the first thing on About's About tab, one rule per card).
class HowTo {
    static get variant() {
        try { return localStorage.getItem("quoridorHowTo") === "deck" ? "deck" : "tab"; } catch (e) { return "tab"; }
    }

    // A small board: n x n squares; t is "h" (under square r, c and c + 1) or "v" (right of square r, c and r + 1).
    static board({n = 5, pawns = [], fences = [], bad = [], dots = [], goals = true, label}) {
        const C = 16, G = 4, S = C + G, size = n * S + G;
        const out = [`<svg class="ht_board" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}">`,
            `<rect width="${size}" height="${size}" rx="5" class="ht_groove"/>`];
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
            const cls = goals && r === 0 ? "ht_goal_top" : goals && r === n - 1 ? "ht_goal_bottom" : "ht_cell";
            out.push(`<rect x="${G + c * S}" y="${G + r * S}" width="${C}" height="${C}" rx="2" class="${cls}"/>`);
        }
        const fence = ([t, r, c], cls) => t === "h"
            ? `<rect x="${G + c * S}" y="${(r + 1) * S}" width="${2 * C + G}" height="${G}" rx="1.5" class="${cls}"/>`
            : `<rect x="${(c + 1) * S}" y="${G + r * S}" width="${G}" height="${2 * C + G}" rx="1.5" class="${cls}"/>`;
        for (const f of fences) out.push(fence(f, "ht_fence"));
        for (const f of bad) {
            out.push(fence(f, "ht_bad"));
            const [t, r, c] = f, x = t === "h" ? G + c * S + C + G / 2 : (c + 1) * S + G / 2, y = t === "h" ? (r + 1) * S + G / 2 : G + r * S + C + G / 2;
            out.push(`<path d="M${x - 4} ${y - 4}l8 8m0-8l-8 8" class="ht_cross"/>`);
        }
        const mid = v => G + v * S + C / 2;
        for (const [r, c] of dots) out.push(`<circle cx="${mid(c)}" cy="${mid(r)}" r="3" class="ht_dot"/>`);
        for (const [r, c, color] of pawns) out.push(`<circle cx="${mid(c)}" cy="${mid(r)}" r="6" class="ht_pawn ${color}"/>`);
        out.push("</svg>");
        return out.join("");
    }

    static rules() {
        return [
            {title: "Reach the far side", text: "Get your pawn to any square of the far row before the bot reaches yours. The tinted row at each end is a pawn's goal.",
                board: {pawns: [[4, 2, "light"], [0, 2, "dark"]], dots: [[3, 2], [2, 2], [1, 2]], label: "Each pawn races to the far row"}},
            {title: "Move one square", text: "On your turn, move one square up, down, left or right. No diagonal steps, and no going through a fence.",
                board: {pawns: [[2, 2, "light"]], fences: [["v", 1, 2]], dots: [[1, 2], [3, 2], [2, 1]], goals: false, label: "The four steps, one blocked by a fence"}},
            {title: "Or place a fence", text: "Instead of moving, put a fence between squares. It's two squares long and blocks both pawns. In the classic game each player has 10.",
                board: {pawns: [[4, 2, "light"], [0, 2, "dark"]], fences: [["h", 0, 1], ["v", 2, 0]], label: "Fences placed between squares"}},
            {title: "Jump the other pawn", text: "When the two pawns are face to face, you can jump straight over the other one.",
                board: {pawns: [[3, 2, "light"], [2, 2, "dark"]], dots: [[1, 2], [4, 2], [3, 1], [3, 3]], goals: false, label: "A straight jump over the other pawn"}},
            {title: "Blocked jump? Step around", text: "If a fence or the edge is right behind the other pawn, you can step to either side of it instead. That's the only diagonal move.",
                board: {pawns: [[3, 2, "light"], [2, 2, "dark"]], fences: [["h", 1, 1]], dots: [[2, 1], [2, 3], [4, 2], [3, 1], [3, 3]], goals: false, label: "A fence behind the other pawn, so the jump goes to the side"}},
            {title: "Fences can't trap anyone", text: "Fences can't overlap or cross, and none may cut off a pawn's last path to its goal. The game only lets you place fences that are allowed.",
                board: {pawns: [[4, 2, "light"]], fences: [["v", 3, 1], ["v", 3, 2]], bad: [["h", 2, 2]], label: "A fence that would seal the pawn in is not allowed"}},
        ];
    }

    static extras() {
        return [
            ["Custom maps", "draw your own board, with blocked squares, starting spots and goal squares, or play someone else's."],
            ["Escape", "both pawns start in the middle, and every edge square is a goal."],
            ["Fences", "give each side its own count, from none to unlimited."],
            ["Head start", "one side gets extra moves at the start."],
            // The controls a fresh tester couldn't place (2026-12-05), explained here rather than on the screens themselves.
            ["Casual or Competitive", "Casual lets you take back moves and shows the bot's read of the game. Competitive turns both off until the game ends."],
            ["Abort or Resign", "until you've made 3 moves, Abort drops the game with no result. After that the same button reads Resign."],
            ["Zen", "hides everything but the board while you play. Press Z, or Leave Zen, to come back."],
        ];
    }

    static controls() {
        return "Tap a square to move, or tap the line between two squares to place a fence. With a mouse it happens at once. On a touch screen, press Confirm or tap it again.";
    }

    constructor(section, pages) {
        this.section = section;
        this.pages = pages;
        this.variant = HowTo.variant;
        section.dataset.variant = this.variant;
        if (this.variant === "deck") this.renderDeck();
        else this.renderTab();
    }

    renderTab() {
        const rules = HowTo.rules().map(r => `<div class="ht_rule">${HowTo.board(r.board)}<div><b>${r.title}</b><p>${r.text}</p></div></div>`);
        this.section.innerHTML = `<h3>How to play</h3><div class="ht_list">${rules.join("")}</div>
            <p class="ht_controls">${HowTo.controls()}</p>
            <h4>In this app</h4><ul class="ht_extras">${HowTo.extras().map(([k, v]) => `<li><b>${k}:</b> ${v}</li>`).join("")}</ul>`;
    }

    renderDeck() {
        const cards = HowTo.rules().map(r => `<div class="ht_card">${HowTo.board(r.board)}<div class="ht_words"><b>${r.title}</b><p>${r.text}</p></div></div>`);
        cards.push(`<div class="ht_card ht_card_list"><div class="ht_words"><b>In this app</b><ul class="ht_extras">${HowTo.extras()
            .map(([k, v]) => `<li><b>${k}:</b> ${v}</li>`).join("")}</ul><p class="ht_controls">${HowTo.controls()}</p></div></div>`);
        this.count = cards.length;
        this.section.innerHTML = `<h3>How to play</h3><div class="ht_deck" tabindex="0" aria-roledescription="carousel" aria-label="How to play">
            <div class="ht_strip">${cards.join("")}</div></div>
            <div class="ht_nav"><button type="button" class="ht_step" data-step="-1" aria-label="Previous rule">‹</button>
            <div class="ht_dots">${cards.map((_, i) => `<button type="button" aria-label="Rule ${i + 1}"></button>`).join("")}</div>
            <button type="button" class="ht_step" data-step="1" aria-label="Next rule">›</button></div>`;
        const deck = this.section.querySelector(".ht_deck");
        this.strip = this.section.querySelector(".ht_strip");
        this.dots = [...this.section.querySelectorAll(".ht_dots button")];
        this.dots.forEach((d, i) => { d.onclick = () => this.go(i); });
        for (const b of this.section.querySelectorAll(".ht_step")) b.onclick = () => this.go(this.at + Number(b.dataset.step));
        let x0 = null;
        deck.onpointerdown = e => { x0 = e.clientX; };
        deck.onpointerup = e => {
            const dx = x0 === null ? 0 : e.clientX - x0;
            x0 = null;
            if (Math.abs(dx) > 40) this.go(this.at + (dx < 0 ? 1 : -1));
        };
        deck.onkeydown = e => {
            const dir = {ArrowLeft: -1, ArrowRight: 1}[e.key];
            if (!dir) return;
            e.preventDefault();
            this.go(this.at + dir);
        };
        this.go(0);
    }

    go(i) {
        if (this.variant !== "deck") return;
        this.at = Math.max(0, Math.min(this.count - 1, i));
        this.strip.style.transform = `translateX(${-100 * this.at}%)`;
        this.dots.forEach((d, j) => d.setAttribute("aria-current", j === this.at));
        for (const b of this.section.querySelectorAll(".ht_step")) b.disabled = this.at + Number(b.dataset.step) < 0 || this.at + Number(b.dataset.step) >= this.count;
    }
}
