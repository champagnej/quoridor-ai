"use strict";

// How to play (his ask, 2026-12-05: "can you have a page explaining the rules", "like a how to play", "possibly in
// about"). Each rule has a small board drawn here. The rules match the engine (game.js): a step is one square up, down,
// left or right; facing pawns jump straight over, and step to the side only when a fence, a blocked square or the edge
// is behind the other pawn; a fence is two squares long, can't overlap or cross another, and can't cut off anyone's
// last path to their goal.
// Its own tab in More (his pick of two versions, 2026-12-05; the one-rule-per-card deck was dropped), on two pages.
class HowTo {
    // A small board: n x n squares; t is "h" (under square r, c and c + 1) or "v" (right of square r, c and r + 1).
    static board({n = 5, pawns = [], fences = [], preview = [], bad = [], dots = [], goals = true, label}) {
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
        for (const f of preview) out.push(fence(f, "ht_fence ht_preview"));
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
            ["Casual or Competitive", "Casual lets you take back moves. Competitive locks in each move. The bot's estimate is shown in both modes."],
            ["Abort or Resign", "until you've made 3 moves, Abort drops the game with no result. After that the same button reads Resign."],
            ["Zen", "hides everything but the board while you play. Press Z, or Leave Zen, to come back."],
        ];
    }

    // How to make a move in this app: page 2, with the app's extras (his ask, 2026-12-05: "move the 'Tap a square...'
    // to the next page i feel like that could look cleaner").
    static controls() {
        return [
            {title: "Move your pawn", text: "Tap your pawn to see where it can go, then tap a lit square. You can also drag the pawn there.",
                board: {pawns: [[3, 2, "light"]], dots: [[2, 2], [4, 2], [3, 1], [3, 3]], goals: false, label: "A picked pawn with its lit squares"}},
            {title: "Place a fence", text: "Tap the line between two squares. With a mouse it goes down at once. On a touch screen it shows first: press Confirm, or tap it again.",
                board: {pawns: [[3, 2, "light"]], preview: [["h", 1, 1]], goals: false, label: "A fence shown before it is placed"}},
        ];
    }

    constructor(section) {
        this.section = section;
        this.page = 0;
        this.render();
    }

    // Two pages (his ask, 2026-12-05: "a simple like 1 2 thing so i can click next page so it fits cleanly on 2 pages"):
    // the six rules, then how to tap and the app's extras. The 1 2 control, a swipe or the arrow keys turn the page.
    render() {
        const row = r => `<div class="ht_rule">${HowTo.board(r.board)}<div><b>${r.title}</b><p>${r.text}</p></div></div>`;
        this.section.innerHTML = `<h3>How to play</h3>
            <div class="ht_page"><div class="ht_list">${HowTo.rules().map(row).join("")}</div></div>
            <div class="ht_page" hidden><div class="ht_list">${HowTo.controls().map(row).join("")}</div>
            <h4>In this app</h4><ul class="ht_extras">${HowTo.extras().map(([k, v]) => `<li><b>${k}:</b> ${v}</li>`).join("")}</ul></div>
            <div class="ht_pager" aria-label="How to play page"></div>`;
        this.pages = Array.from(this.section.querySelectorAll(".ht_page"));
        this.pager = new SlideTrack(this.section.querySelector(".ht_pager"), ["1", "2"], i => this.show(i));
        this.pager.live = true;
        this.pager.set(this.page);
        let swipe = null;
        this.section.addEventListener("pointerdown", e => {
            if (e.target.closest(".ht_pager")) return;
            swipe = {x: e.clientX, y: e.clientY};
        });
        this.section.addEventListener("pointerup", e => {
            if (!swipe) return;
            const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
            swipe = null;
            if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) this.show(dx < 0 ? 1 : 0);
        });
        this.section.addEventListener("pointercancel", () => { swipe = null; });
        document.addEventListener("keydown", e => {
            if (!this.section.offsetParent || e.target.closest?.("input, textarea, .slide_track")) return;
            if (e.key === "ArrowRight") this.show(1);
            else if (e.key === "ArrowLeft") this.show(0);
        });
    }

    show(i) {
        this.page = i;
        this.pages.forEach((page, j) => { page.hidden = j !== i; });
        this.pager.set(i);
    }
}
