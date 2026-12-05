"use strict";

// Less crowded pages (his round 3 picks, 2026-12-04). New game folds the fences and head start away under an Options
// row that shows a one-line summary, About has three tabs, and Analysis has two tabs (Analysis and Moves). Only what
// is shown changes here: no game, bot or map logic.
class Pages {
    constructor(view) {
        this.view = view;

        // New game: the Options row opens the fence sliders and the head start.
        this.newGame = document.getElementById("new_game_main");
        this.options = this.newGame.querySelector(".ng_options");
        this.options.querySelector(".ng_row").onclick = () => this.openOptions(!this.options.classList.contains("open"));
        // The summary follows the sliders and the map, whoever changes them.
        new MutationObserver(() => this.summarize()).observe(this.newGame,
            {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"]});

        // About.
        this.about = document.getElementById("about_box");
        for (const b of this.about.querySelectorAll(".about_tabs button")) b.onclick = () => this.showAboutTab(b.dataset.tab);
        this.showAboutTab("games");

        // Analysis.
        this.panel = document.getElementById("analysis_panel");
        for (const b of this.panel.querySelectorAll(".an_tabs button")) b.onclick = () => this.showPane(b.dataset.pane);
        let pane = "analysis";
        try { pane = localStorage.getItem("quoridorPane") || pane; } catch (e) { /* storage blocked */ }
        this.showPane(pane);
        this.summarize();
    }

    openOptions(open) {
        this.options.classList.toggle("open", open);
        this.options.querySelector(".ng_row").setAttribute("aria-expanded", open);
    }

    // "10 fences each · even", or "You 8 · Bot 10 fences · You +1 head start · not rated".
    summarize() {
        const view = this.view, el = this.options.querySelector('[data-value="options"]');
        if (!view.fences || !el) return;
        const label = View.fenceLabel, {human, bot} = view.fences;
        const fences = human === bot ? (human > 20 ? "Unlimited fences" : human + (human === 1 ? " fence" : " fences") + " each")
            : "You " + label(human) + " · Bot " + label(bot) + " fences";
        const start = View.headStartLabel(view.headStart || 0);
        const note = document.getElementById("odds_note");
        const text = fences + " · " + (start === "Even" ? "even" : start + " head start")
            + (note.classList.contains("hidden") ? "" : " · not rated");
        if (el.textContent !== text) el.textContent = text;
    }

    showAboutTab(tab) {
        this.about.dataset.tab = tab;
        for (const b of this.about.querySelectorAll(".about_tabs button")) {
            b.classList.toggle("selected", b.dataset.tab === tab);
            b.setAttribute("aria-pressed", b.dataset.tab === tab);
        }
        this.about.querySelector(".card").scrollTop = 0;
    }

    // Two tabs since 2026-12-04: the old Graph, Best lines and Accuracy tabs (and saved picks of them) open Analysis.
    showPane(pane) {
        if (["graph", "lines", "accuracy"].includes(pane)) pane = "analysis";
        if (!this.panel.querySelector(`.an_tabs button[data-pane="${pane}"]`)) pane = "analysis";
        this.panel.dataset.pane = pane;
        for (const b of this.panel.querySelectorAll(".an_tabs button")) {
            b.classList.toggle("selected", b.dataset.pane === pane);
            b.setAttribute("aria-pressed", b.dataset.pane === pane);
        }
        try { localStorage.setItem("quoridorPane", pane); } catch (e) { /* storage blocked */ }
        // The move list can't follow the board while its tab is hidden, so it catches up when shown.
        const list = this.panel.querySelector(".an_panes"), current = document.querySelector("#analysis_moves [aria-current]");
        if (pane === "moves" && current) {
            const top = current.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
            list.scrollTop = Math.max(0, top - list.clientHeight / 2);
        }
    }
}
