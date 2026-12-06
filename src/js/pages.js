"use strict";

// Less crowded pages (his round 3 picks, 2026-12-04): About has three tabs, and Analysis has two tabs (Analysis and
// Moves). Only what is shown changes here: no game, bot or map logic.
class Pages {
    constructor(view) {
        this.view = view;

        // About.
        this.about = document.getElementById("about_box");
        // How to play is its own tab, or the first thing on the About tab (the two versions, HowTo.variant).
        this.howTo = new HowTo(document.getElementById("how_to_play"), this);
        this.about.dataset.howto = this.howTo.variant;
        const tab = this.howTo.variant === "tab";
        this.aboutTabs = tab ? ["howto", "games", "settings", "info"] : ["games", "settings", "info"];
        this.aboutTrack = new SlideTrack(document.getElementById("about_tabs"), (tab ? ["How to play"] : []).concat(["Games", "Settings", "About"]),
            i => this.showAboutTab(this.aboutTabs[i]));
        this.showAboutTab("games");

        // Analysis.
        this.panel = document.getElementById("analysis_panel");
        for (const b of this.panel.querySelectorAll(".an_tabs button")) b.onclick = () => this.showPane(b.dataset.pane);
        let pane = "analysis";
        try { pane = localStorage.getItem("quoridorPane") || pane; } catch (e) { /* storage blocked */ }
        this.showPane(pane);

        // Zen: just the board and the scoreboards while you play (his ask, 2026-12-04). It stays on for later games
        // until you leave it. Any other page, or the end of a game, brings the rail back.
        let zen = false;
        try { zen = localStorage.getItem("quoridorZen") === "1"; } catch (e) { /* storage blocked */ }
        this.setZen(zen);
        document.getElementById("zen_exit").onclick = () => this.setZen(false);
        document.addEventListener("keydown", e => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.("input, textarea, select, dialog")) return;
            if (e.key === "z" || e.key === "Z") this.setZen(!this.zen);
            else if (e.key === "Escape" && this.zen) this.setZen(false);
        });
    }

    setZen(on) {
        this.zen = on;
        document.documentElement.classList.toggle("zen", on);
        try { localStorage.setItem("quoridorZen", on ? "1" : "0"); } catch (e) { /* storage blocked */ }
    }

    // From the welcome card and New game's How to play link.
    openHowTo() {
        this.view.showAbout();
        this.showAboutTab(this.howTo.variant === "tab" ? "howto" : "info");
        this.howTo.go(0);
    }

    showAboutTab(tab) {
        this.about.dataset.tab = tab;
        this.aboutTrack.set(this.aboutTabs.indexOf(tab));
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
