"use strict";

// Round 3 (2026-12-04): two less crowded versions each of New game, About and Analysis. The page draws both; which one
// shows is html[data-v="1" | "2"], set before the first paint from localStorage.quoridorR3. Version 1: New game folds the
// fences away under Options, About has three tabs, Analysis shows one pane at a time under tabs. Version 2: New game
// is one row per choice, About is a short menu of pages, Analysis keeps everything below the buttons behind More.
// Only what is shown changes here: no game, bot or map logic.
class Pages {
    constructor(view) {
        this.view = view;
        this.v = document.documentElement.dataset.v === "2" ? 2 : 1;

        // New game: a row opens its choices. In version 2 only one is open at a time.
        this.newGame = document.getElementById("new_game_main");
        for (const group of this.newGame.querySelectorAll(".ng_group")) {
            const row = group.querySelector(".ng_row");
            if (group.classList.contains("ng_map")) {
                row.onclick = () => document.getElementById("map_pick").click();
                continue;
            }
            row.onclick = () => this.openRow(group, !group.classList.contains("open"));
        }
        // Picking a level in version 2 closes its row again: the value shows on the row.
        document.getElementById("level_picker").addEventListener("click", e => {
            if (this.v === 2 && e.target.closest("button")) this.openRow(this.newGame.querySelector(".ng_level"), false);
        });
        new MutationObserver(() => this.summarize()).observe(this.newGame,
            {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"]});

        // About.
        this.about = document.getElementById("about_box");
        for (const b of this.about.querySelectorAll("[data-tab]:is(button)")) b.onclick = () => this.showAboutTab(b.dataset.tab);
        this.about.querySelector(".about_back").onclick = () => this.showAboutTab("");
        this.showAboutTab(this.v === 2 ? "" : "games");

        // Analysis.
        this.panel = document.getElementById("analysis_panel");
        for (const b of this.panel.querySelectorAll(".an_tabs button")) b.onclick = () => this.showPane(b.dataset.pane);
        this.more = this.panel.querySelector(".an_more");
        this.more.onclick = () => this.toggleMore();
        let pane = "graph";
        try { pane = localStorage.getItem("quoridorPane") || pane; } catch (e) { /* storage blocked */ }
        this.showPane(pane);
        this.summarize();
    }

    openRow(group, open) {
        if (open && this.v === 2) for (const other of this.newGame.querySelectorAll(".ng_group.open")) this.openRow(other, false);
        group.classList.toggle("open", open);
        group.querySelector(".ng_row").setAttribute("aria-expanded", open);
    }

    // The value each row shows: the level, the map, and "10 fences each · even" for the options.
    summarize() {
        const view = this.view, set = (key, text) => {
            const el = this.newGame.querySelector(`[data-value="${key}"]`);
            if (el && el.textContent !== text) el.textContent = text;
        };
        set("level", this.newGame.querySelector(".ai_level.selected")?.textContent || "");
        set("map", view.mapEditor?.map?.name || "Standard");
        if (!view.fences) return;
        const label = View.fenceLabel, {human, bot} = view.fences;
        const fences = human === bot ? (human > 20 ? "Unlimited fences" : human + (human === 1 ? " fence" : " fences") + " each")
            : "You " + label(human) + " · Bot " + label(bot) + " fences";
        const start = View.headStartLabel(view.headStart || 0);
        const note = document.getElementById("odds_note");
        set("options", fences + " · " + (start === "Even" ? "even" : start + " head start")
            + (note.classList.contains("hidden") ? "" : " · not rated"));
    }

    // "" is version 2's menu.
    showAboutTab(tab) {
        this.about.dataset.tab = tab;
        for (const b of this.about.querySelectorAll(".about_tabs button")) {
            b.classList.toggle("selected", b.dataset.tab === tab);
            b.setAttribute("aria-pressed", b.dataset.tab === tab);
        }
        this.about.querySelector(".card").scrollTop = 0;
    }

    // Called each time About opens: version 2 starts at its menu, with each row's value fresh.
    aboutOpened() {
        if (this.v === 2) this.showAboutTab("");
        const saved = Object.keys(GameRecorder.savedGames()).length;
        this.about.querySelector('[data-value="games"]').textContent = saved + " saved";
        this.about.querySelector('[data-value="settings"]').textContent = "Sharing " + (GameRecorder.sharing() ? "on" : "off");
    }

    showPane(pane) {
        if (!this.panel.querySelector(`.an_pane[data-pane="${pane}"]`)) pane = "graph";
        this.panel.dataset.pane = pane;
        for (const b of this.panel.querySelectorAll(".an_tabs button")) {
            b.classList.toggle("selected", b.dataset.pane === pane);
            b.setAttribute("aria-pressed", b.dataset.pane === pane);
        }
        try { localStorage.setItem("quoridorPane", pane); } catch (e) { /* storage blocked */ }
    }

    toggleMore(open = !this.panel.classList.contains("more_open")) {
        this.panel.classList.toggle("more_open", open);
        this.more.setAttribute("aria-expanded", open);
        this.more.querySelector("span").textContent = open ? "Less" : "More";
    }
}
