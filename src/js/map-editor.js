"use strict";

// A row of choices with a highlight that slides between them: Bot level and Map on New game (his ask, 2026-12-05: "the
// bot slider should show all the levels, and you slide to highlight one of them"). Tap a label or drag along the row;
// it snaps to the nearest one. Arrow keys move it too. Blocked choices are greyed and skipped.
// A label {text, step: true} is a narrow unnamed step between two named choices (his pick, 2026-12-16: three levels
// between Average and Good as steps, with the picked one's name shown under the row).
class SlideTrack {
    static STEP_WIDTH = 0.32;  // a step's width, where a named choice is 1

    constructor(el, labels, onPick, onShow = null) {
        this.el = el;
        this.onPick = onPick;
        this.onShow = onShow;  // called with the choice under a drag, before it is let go
        this.at = 0;
        this.count = labels.length;
        this.blocked = new Set();
        el.classList.add("slide_track");
        el.setAttribute("role", "radiogroup");
        el.style.setProperty("--n", labels.length);
        this.pill = document.createElement("span");
        this.pill.className = "slide_pill";
        this.pill.setAttribute("aria-hidden", "true");
        el.replaceChildren(this.pill);
        this.names = labels.map(label => label.text ?? label);
        this.widths = labels.map(label => label.step ? SlideTrack.STEP_WIDTH : 1);
        if (labels.some(label => label.step)) {
            el.classList.add("stepped");
            this.caption = document.createElement("p");
            this.caption.className = "slide_caption";
            this.caption.setAttribute("aria-hidden", "true");
            el.after(this.caption);
            this.columns();
        }
        this.buttons = labels.map((label, i) => {
            const b = document.createElement("button");
            b.type = "button";
            b.setAttribute("role", "radio");
            if (label.step) {
                b.className = "slide_step";
                b.setAttribute("aria-label", label.text);
                b.title = label.text;
            } else b.textContent = this.names[i];
            // Pointer taps go through the drag below; this is Enter or Space.
            b.onclick = e => { if (e.detail === 0) this.pick(i); };
            b.onkeydown = e => {
                const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key];
                if (!step) return;
                e.preventDefault();
                for (let j = this.at + step; j >= 0 && j < this.count; j += step) {
                    if (!this.blocked.has(j)) { this.pick(j); this.buttons[j].focus(); break; }
                }
            };
            el.appendChild(b);
            return b;
        });
        el.onpointerdown = e => {
            if (e.button !== 0 || this.blocked.size >= this.count - 1) return;
            this.drag = {from: this.at};
            this.show(this.indexAt(e));
            try { el.setPointerCapture(e.pointerId); } catch (err) { /* a pointer that is already gone */ }
        };
        el.onpointermove = e => {
            if (!this.drag) return;
            this.show(this.indexAt(e, true));
            // A track that switches what is on screen does it as you pass each choice (his ask, 2026-12-07).
            if (this.live && this.shown !== this.at) {
                this.drag.picked = true;
                this.pick(this.shown);
            }
        };
        el.onpointerup = () => {
            if (!this.drag) return;
            const done = this.drag.picked && this.shown === this.at;
            this.drag = null;
            if (!done) this.pick(this.shown);
        };
        el.onpointercancel = () => {
            if (!this.drag) return;
            this.drag = null;
            this.show(this.at);
            this.onShow?.(this.at);
        };
    }

    setCount(count) {
        this.count = count;
        this.el.style.setProperty("--n", count);
        this.buttons.forEach((b, j) => { b.hidden = j >= count; });
        if (this.caption) {
            this.columns();
            this.show(Math.min(this.shown ?? this.at, count - 1));
        }
    }

    // A track with steps sizes its columns by weight: named choices 1, steps STEP_WIDTH.
    columns() {
        this.el.style.gridTemplateColumns = this.widths.slice(0, this.count).map(w => `minmax(0, ${w}fr)`).join(" ");
    }

    // The nearest choice under the pointer that isn't blocked. While dragging, the choice held now keeps a little past
    // its own edges, so a pointer resting on the line between two does not flip back and forth.
    indexAt(e, dragging = false) {
        const box = this.el.getBoundingClientRect(), n = this.count;
        // x in choices: 2.5 is the middle of the third choice, however wide each one is.
        const widths = this.widths.slice(0, n), total = widths.reduce((s, w) => s + w, 0);
        let left = (e.clientX - box.left) / box.width * total, x = n - 0.001;
        for (let i = 0; i < n; i++) {
            if (left < widths[i]) { x = i + Math.max(0, left) / widths[i]; break; }
            left -= widths[i];
        }
        if (dragging && Math.abs(x - this.shown - 0.5) < 0.7) return this.shown;
        const want = Math.max(0, Math.min(n - 1, Math.floor(x)));
        let best = this.shown ?? this.at;
        for (let i = 0; i < n; i++) if (!this.blocked.has(i) && Math.abs(i - want) < Math.abs(best - want)) best = i;
        return this.blocked.has(want) ? best : want;
    }

    show(i) {
        if (this.drag && i !== this.shown) this.onShow?.(i);
        this.shown = i;
        this.el.style.setProperty("--at", i);
        if (this.caption) {
            const widths = this.widths.slice(0, this.count), total = widths.reduce((s, w) => s + w, 0);
            this.el.style.setProperty("--pill-left", widths.slice(0, i).reduce((s, w) => s + w, 0) / total);
            this.el.style.setProperty("--pill-width", widths[i] / total);
            // Only a step needs its name spelled out; the line keeps its height so nothing below jumps.
            // Under the step itself, kept inside the row's edges.
            const middle = (widths.slice(0, i).reduce((s, w) => s + w, 0) + widths[i] / 2) / total;
            this.caption.style.setProperty("--middle", middle);
            this.caption.textContent = this.widths[i] < 1 ? this.names[i] : "";
        }
        this.buttons.forEach((b, j) => {
            b.classList.toggle("selected", j === i);
            b.setAttribute("aria-checked", j === i);
            b.tabIndex = j === i ? 0 : -1;
        });
    }

    set(i, blocked = []) {
        this.at = i;
        this.blocked = new Set(blocked);
        this.buttons.forEach((b, j) => { b.disabled = this.blocked.has(j); });
        this.show(i);
    }

    pick(i) {
        if (this.blocked.has(i)) return;
        this.set(i, [...this.blocked]);
        this.onPick(i);
    }
}

class MapEditor {
    static EMPTY = "mine-empty";  // Custom, My maps, with no maps yet
    static TOOL_HINTS = {
        fence: "Tap or drag along the lines between squares. These fences are there from the start and don't use up anyone's fences.",
        barriers: "Tap squares to block them. No pawn can stand on a blocked square. Tap again to clear one.",
        bottom: "Tap a square to put White's pawn there.",
        top: "Tap a square to put Black's pawn there.",
        "bottom-goals": "Tap squares White must reach to win. Tap a goal again to remove it.",
        "top-goals": "Tap squares Black must reach to win. Tap a goal again to remove it.",
        erase: "Tap or drag to remove fences, blocked squares and goals.",
    };

    constructor(view) {
        this.view = view;
        this.saved = [];
        this.unreadable = [];  // saved maps this version can't open: kept as they are, never dropped
        this.choice = null;
        // Game modes (his ask, 2026-12-04: "instead of default it could be gamemodes, so standard, control the center,
        // etc.. and then you can change the width/height of each"). Each mode keeps its own size; nothing is saved
        // as a map. Standard at 9x9 is the classic board on the classic engine.
        this.modes = {standard: {w: 9, h: 9}, center: {w: 9, h: 9}, escape: {w: 18, h: 18}};
        this.fourMode = "standard";
        this.fourModes = {standard: {w: 9, h: 9}, center: {w: 9, h: 9}, escape: {w: 12, h: 12}};
        try {
            const stored = GameRecorder.mapStore(), four = GameRecorder.mapStore(true);
            const items = new Map([...stored.saved, ...four.saved].map(item => [item?.id, item]));
            for (const item of items.values()) {
                let ok = false;
                try { ok = !QMaps.problem(item.map); } catch (e) { /* unreadable */ }
                if (ok) this.saved.push(MapEditor.entry(item));
                else this.unreadable.push(item);
            }
            this.choice = stored.choice || null;
            const publicPick = stored.publicPick ?? four.publicPick;
            if (publicPick && !QMaps.problem(publicPick)) this.publicPick = QMaps.clean(publicPick);
            if (MapEditor.MODES.some(m => m.key === stored.fourMode)) this.fourMode = stored.fourMode;
            for (const [target, source] of [[this.modes, stored.modes], [this.fourModes, stored.fourModes]]) {
                for (const key of Object.keys(target)) {
                    const size = source?.[key];
                    const sizes = MapEditor.MODES.find(m => m.key === key).sizes;
                    if (sizes.includes(size?.w) && sizes.includes(size?.h))
                        target[key] = {w: size.w, h: size.h, split: !!size.split || size.w !== size.h};
                }
            }
        } catch (e) { /* storage blocked */ }

        this.list = document.getElementById("map_list");
        this.editor = document.getElementById("map_editor");
        this.name = document.getElementById("map_name");
        this.check = document.getElementById("map_check");
        this.tools = Array.from(document.querySelectorAll("#map_tools button"));
        this.saveButton = document.getElementById("map_save");
        this.playerCount = new SlideTrack(document.getElementById("map_players"), ["2", "4"], i => {
            const players = i ? 4 : 2;
            if ((this.draft.players ?? 2) === players) return;
            this.remember();
            this.draft = QMaps.withPlayers(this.draft, players);
            this.selectTool("fence");
            this.renderDraft();
        });
        document.getElementById("map_players_row").hidden = !view.labs;
        this.seatPicker = new SlideTrack(document.getElementById("map_tool_seat"),
            FourPlayerGame.sides.map((_, i) => View.pawnName("local-four", i)),
            i => {
                document.getElementById("map_tools").dataset.seat = String(i);
                if (!this.board.dataset.tool.startsWith("seat-")) this.selectTool("seat-start");
            });
        this.playButton = document.getElementById("map_play");
        this.shareButton = document.getElementById("map_share");

        this.board = document.getElementById("map_editor_board");
        // Press and drag to paint several squares or fences in one stroke (his ask, 2026-12-03). One stroke is one undo step.
        this.board.onpointerdown = e => {
            if (e.button !== 0) return;
            e.preventDefault();
            this.stroke = {before: structuredClone(this.draft), adding: null, last: null};
            this.editBoard(e);
        };
        window.addEventListener("pointermove", e => { if (this.stroke) this.editBoard(e); });
        const endStroke = () => {
            if (!this.stroke) return;
            const {before} = this.stroke;
            this.stroke = null;
            if (JSON.stringify(before) === JSON.stringify(this.draft)) return;
            this.done.push(before);
            this.undone = [];
            this.undoButton.disabled = false;
            this.redoButton.disabled = true;
        };
        window.addEventListener("pointerup", endStroke);
        window.addEventListener("pointercancel", endStroke);

        // Map is a row like Bot level: the game modes, then Custom maps. While it is dragged the board shows each one
        // (his ask, 2026-12-05: "i like how it drags from standard/center, but make it reflect in the maps").
        const modes = MapEditor.MODES, custom = modes.length;
        this.slider = new SlideTrack(document.getElementById("map_slider"), [...modes.map(m => m.label), "Custom"], at => {
            if (this.isFourSetup()) {
                if (at < custom) this.selectFourMode(modes[at].key);
                return;
            }
            if (at < custom) this.select(modes[at].id);
            else if (!this.customMap) this.openCustom();
        }, at => {
            this.previewRows(at);
            this.view.previewMap(at === this.slider.at ? undefined
                : this.isFourSetup() ? (at < custom ? this.fourModeMap(modes[at].key) : undefined)
                : at < custom ? this.modeMap(modes[at].key) : this.customMap || this.firstCustom());
        });
        // The Custom maps panel.
        try { this.tab = localStorage.getItem("quoridorMapTab"); } catch (e) { this.tab = null; }
        if (this.tab !== "mine" && this.tab !== "public") this.tab = null;
        this.source = new SlideTrack(document.getElementById("map_source"), ["My maps", "Public"], i => this.showSource(i ? "public" : "mine"));
        this.source.live = true;
        // Every way in lands on the Maps page: Map editor (with the shown map picked out), a tap on the shown map, and the
        // empty My maps card, which opens it ready to draw a new map (his asks, 2026-12-05).
        document.getElementById("map_open").onclick = () => this.openPage({map: this.customMap});
        document.getElementById("map_create").onclick = () => this.openPage({create: true});
        this.wireCarousel();
        try { this.lastCustom = localStorage.getItem("quoridorLastMap"); } catch (e) { this.lastCustom = null; }
        this.sizeFold = document.getElementById("ng_size");
        // Width and height typed in Size's value column; with Square ticked either one sets both.
        for (const dim of ["w", "h"]) {
            View.wireTypedNumber(document.getElementById("ng_size_" + dim), (text, done) => {
                if (!/^\d+$/.test(text)) return null;
                const n = Number(text), sizes = MapEditor.MODES.find(m => m.key === this.sizeKey)?.sizes ?? QMaps.SIZES;
                if (sizes.includes(n)) return n;
                if (!done) return null;  // "1" on the way to "13"
                return sizes.find(size => size >= n) ?? sizes.at(-1);  // an even or out-of-range size goes up to the next one
            }, n => this.setSize(dim, n), () => this.renderSize(this.sizeKey));
        }
        this.sizeRow = document.getElementById("set_size");
        document.getElementById("map_list_new").onclick = () => this.edit();
        // My maps and Public, on the same sliding control as the rest (his ask, 2026-12-05).
        this.tabs = new SlideTrack(document.getElementById("map_tabs"), ["My maps", "Public"], i => this.showList(i ? "public" : "mine"));
        this.tabs.live = true;
        this.main = document.getElementById("new_game_main");
        document.getElementById("map_list_close").onclick = () => this.closeList(true);
        const rows = document.getElementById("map_rows"), restore = () => { if (MapEditor.canHover()) this.view.previewMap(); };
        rows.addEventListener("mouseleave", restore);
        rows.addEventListener("focusout", event => { if (!rows.contains(event.relatedTarget)) restore(); });
        for (const button of this.tools) button.onclick = () => this.selectTool(button.dataset.tool);
        this.saveButton.onclick = () => this.save();
        this.playButton.onclick = () => {
            if (this.save()) view.playSelectedMap();
        };
        this.shareButton.onclick = () => this.share(this.editedMap(), this.editor);
        document.getElementById("map_cancel").onclick = () => this.editor.close();
        this.wireDesign();
        this.deleteButton = document.getElementById("map_delete");
        this.disarmDelete = View.pressTwice(this.deleteButton, "Tap again to delete for good", () => {
            const id = this.editing, item = this.saved.find(m => m.id === id);
            if (!item) return;
            if (this.view.fourMap === item.map) this.view.selectFourMap(null);
            this.saved = this.saved.filter(m => m.id !== id);
            MapEditor.setGone([...MapEditor.gone(), id]);  // so a linked device drops it too
            if (this.choice === id) this.select(null);
            else this.persist();
            this.editor.close();
        }, 8);
        // The editor is a page, not a popup, so the rail stays usable (his ask, 2026-12-04). Escape closes Settings or
        // the maps menu first, then backs out.
        this.editor.addEventListener("keydown", event => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            if (!this.sheet.hidden || !this.menu.hidden) this.closePanels();
            else this.editor.close();
        });
        // The editor goes back to the Maps page when it was opened from there, else to New game.
        this.editor.addEventListener("close", () => {
            if (!this.list.hidden && !this.listFresh) this.showList(this.tab);
            this.listFresh = false;
            if (this.returnToList) this.renderCustom();
        });

        this.dimensions = {
            width: document.getElementById("map_width"),
            height: document.getElementById("map_height")
        };
        for (const [axis, stepper] of Object.entries(this.dimensions)) {
            const [smaller, larger] = stepper.querySelectorAll("button");
            smaller.onclick = () => this.stepSize(axis, -1);
            larger.onclick = () => this.stepSize(axis, 1);
        }
        // Public or Private (his asks: public by default, 2026-12-03; "make it easy to toggle in the editor", 2026-12-05).
        this.privacy = new SlideTrack(document.getElementById("map_privacy"), ["Public", "Private"], i => this.setPublic(!i));
        this.barrierFences = document.getElementById("map_barrier_fences");
        this.barrierFences.onchange = () => {
            this.remember();
            if (this.barrierFences.checked) delete this.draft.barrierFences;
            else this.draft.barrierFences = false;
            this.renderDraft();
        };
        this.undoButton = document.getElementById("map_undo");
        this.redoButton = document.getElementById("map_redo");
        this.undoButton.onclick = () => this.undo(this.undone, this.done);
        this.redoButton.onclick = () => this.undo(this.done, this.undone);

        this.steppers = {
            bottom: document.getElementById("map_fences_bottom"),
            top: document.getElementById("map_fences_top"),
            left: document.getElementById("map_fences_left"),
            right: document.getElementById("map_fences_right")
        };
        for (const [side, box] of Object.entries(this.steppers)) {
            View.wireFenceSlider(box, n => this.setFences(side, n));
            box.querySelector("input").addEventListener("change", () => { this.sliding = null; });
        }
    }

    isFourSetup() {
        return this.view.labs && this.view.setupType === "local-four";
    }

    activeModes() {
        return this.isFourSetup() ? this.fourModes : this.modes;
    }

    fourModeMap(key = this.fourMode) {
        const {w, h} = this.fourModes[key];
        return QMaps.fourModeMap(key, w, h, this.view.fourFences[key]);
    }

    selectFourMode(key) {
        if (!this.fourModes[key]) return;
        this.fourMode = key;
        this.view.fourMap = null;
        this.syncSetup();
        this.view.updateFourBotSettings();
        this.view.previewMap();
        this.persist();
    }

    matchFourMode(map) {
        const w = map.width ?? map.size, h = map.size, walls = map.walls?.bottom;
        for (const {key, sizes} of MapEditor.MODES) {
            if (!sizes.includes(w) || !sizes.includes(h)) continue;
            const built = QMaps.fourModeMap(key, w, h, walls);
            if (built && QMaps.findIdentical([built], map) === 0) return key;
        }
        return null;
    }

    syncSetup() {
        const fencesRow = document.getElementById("set_fences");
        if (this.isFourSetup()) {
            this.slider.setCount(MapEditor.MODES.length);
            this.slider.set(MapEditor.MODES.findIndex(m => m.key === this.fourMode));
            document.getElementById("map_custom").hidden = true;
            if (this.view.fourMap) {
                this.renderSize(null);
                document.getElementById("map_rule").textContent = "Custom map: " + this.view.fourMap.name;
                fencesRow.hidden = true;
            } else {
                fencesRow.hidden = false;
                this.renderSize(this.fourMode);
                this.view.renderFencePicker();
            }
            return;
        }
        this.slider.setCount(MapEditor.MODES.length + 1);
        fencesRow.hidden = false;
        const saved = this.customMap, empty = this.choice === MapEditor.EMPTY;
        const picked = saved || empty ? "custom" : this.modeKey();
        this.renderSlider(this.modeIndex());
        this.renderSize(picked === "custom" ? null : picked);
        this.renderCustom();
        this.view.renderFencePicker();
    }

    // Four-player setup has its own map choice, so switching tabs keeps the two-player settings.
    fourPlayerMaps() {
        const maps = this.saved.map(item => item.map).filter(map => map.players === 4);
        for (const map of this.publicMaps ?? []) {
            if (map.players === 4 && QMaps.findIdentical(maps, map) < 0) maps.push(map);
        }
        return maps;
    }

    // A map saved in My maps, if that is what's picked.
    get savedMap() {
        const map = this.saved.find(item => item.id === this.choice)?.map;
        return map?.players !== 4 ? map ?? null : null;
    }

    // The board a game mode makes at its current size, or null for the classic 9x9 Standard.
    modeMap(key) {
        const {w, h} = this.modes[key], size = w + "×" + h;
        if (key === "standard") return w === 9 && h === 9 ? null : QMaps.clean({name: "Standard " + size, size: h, width: w});
        if (key === "escape") return QMaps.escapeMap(w, h);
        const center = [(h - 1) / 2, (w - 1) / 2];
        return QMaps.clean({name: "Control the center " + size, size: h, width: w, goals: {bottom: [center], top: [center]}});
    }

    // The picked custom map: one of My maps, or a public map being shown.
    get customMap() {
        if (this.choice === "public" && this.publicPick?.players !== 4) return this.publicPick ?? null;
        return this.savedMap;
    }

    // The map a new game is played on: a custom map, or the picked game mode at its size (null = classic 9x9).
    get map() {
        return this.customMap || this.modeMap(this.modeKey());
    }

    // The picked game mode's key, when no custom map is picked.
    modeKey() {
        return MapEditor.MODES.find(m => m.id && m.id === this.choice)?.key ?? "standard";
    }

    modeIndex() {
        return this.customMap || this.choice === MapEditor.EMPTY ? MapEditor.MODES.length : MapEditor.MODES.findIndex(m => m.key === this.modeKey());
    }

    // Custom maps for the panel: My maps, or the built-in maps then everyone's public ones.
    customList(tab = this.tab) {
        if (tab === "mine") return this.saved.filter(item => item.map.players !== 4).map(({id, map}) => ({id, map}));
        if (!this.publicMaps) this.loadPublic();
        return (this.publicMaps || QMaps.SAMPLES).filter(map => map.players !== 4).map(map => ({map}));
    }

    async loadPublic() {
        if (this.loadingPublic) return;
        this.loadingPublic = true;
        const shown = QMaps.SAMPLES.map(map => QMaps.clean(map));
        this.publicFailed = false;
        try {
            const r = await fetch(this.publicMapsUrl(), {cache: "no-store"});
            for (const {map} of (await r.json()).maps || []) {
                let clean;
                try { clean = QMaps.clean(map); if (QMaps.problem(clean)) continue; } catch (e) { continue; }
                if (QMaps.findIdentical(shown, clean) < 0) shown.push(clean);
            }
        } catch (e) { this.publicFailed = true; }  // offline: the built-in maps show, and opening Public tries again
        this.loadingPublic = false;
        this.publicMaps = shown;
        this.renderCustom();
    }

    // Where the picked map sits in the list now shown, or -1.
    browseIndex(list) {
        if (this.tab === "mine") return list.findIndex(item => item.id === this.choice);
        const map = this.customMap;
        return map ? QMaps.findIdentical(list.map(item => item.map), map) : -1;
    }

    pickAt(list, i) {
        const item = list[i];
        if (!item) return;
        if (item.id) this.select(item.id);
        else {
            this.publicPick = item.map;
            this.select("public");
        }
    }

    // The map Custom maps would show first: the last one played from My maps, else the list's first.
    firstCustom() {
        if (this.tab === "public" && this.publicPick && this.publicPick.players !== 4) return this.publicPick;
        const last = this.saved.find(item => item.id === this.lastCustom && item.map.players !== 4);
        if (last) return last.map;
        const list = this.customList(this.tab ?? (this.saved.some(({map}) => map.players !== 4) ? "mine" : "public"));
        if (!list.length) return undefined;  // an empty My maps: the board keeps showing the picked map
        return list[0]?.map || QMaps.clean(QMaps.SAMPLES[0]);
    }

    openCustom() {
        if (this.tab === "public" && this.publicPick && this.publicPick.players !== 4) this.select("public");  // the public map last shown
        else if (this.saved.some(item => item.id === this.lastCustom && item.map.players !== 4) && this.tab !== "public") {
            this.tab = "mine";
            this.select(this.lastCustom);
        } else this.showSource(this.tab ?? (this.saved.some(({map}) => map.players !== 4) ? "mine" : "public"));
    }

    showSource(tab) {
        this.tab = tab;
        if (tab === "public" && this.publicFailed) this.loadPublic();
        try { localStorage.setItem("quoridorMapTab", tab); } catch (e) { /* storage blocked */ }
        const list = this.customList();
        if (this.browseIndex(list) < 0 && list.length) this.pickAt(list, 0);
        else if (!list.length) this.select(MapEditor.EMPTY);  // My maps with none yet: the Create a map card
        this.renderCustom();
    }

    // The shown map, if it is one of yours.
    shownMine() {
        const map = this.customMap;
        return map ? this.saved[QMaps.findIdentical(this.saved.map(item => item.map), map)] || null : null;
    }

    renderCustom() {
        const panel = document.getElementById("map_custom"), map = this.customMap, empty = this.choice === MapEditor.EMPTY;
        panel.hidden = !map && !empty;
        if (panel.hidden) return;
        this.source.set(this.tab === "public" ? 1 : 0);
        // One way to make a map while there are none: the card, not also "Map editor".
        document.getElementById("map_create").hidden = !empty;
        document.getElementById("map_open").hidden = empty;
        for (const id of ["map_carousel", "map_dots"]) document.getElementById(id).hidden = empty;
        if (empty) {
            this.slideList = [];
            this.slideIndex = -1;
            return;
        }
        const list = this.customList(), i = this.browseIndex(list), n = list.length;
        // The shown map with its neighbors on either side, ready to slide in; a longer slide adds the ones between.
        this.slideList = list;
        this.slideIndex = i;
        this.slides = new Map();
        document.getElementById("map_strip").replaceChildren();
        this.addSlide(0);
        if (i > 0) this.addSlide(-1);
        if (i >= 0 && i < n - 1) this.addSlide(1);
        // One dot per map. Seven show at a time; with more, the row slides so the amber one stays near the middle.
        const dots = document.getElementById("map_dots");
        dots.hidden = n < 2;
        dots.style.setProperty("--slots", Math.min(n, 7));
        this.dotRow.replaceChildren(...list.map((item, j) => {
            const dot = document.createElement("button");
            dot.type = "button";
            dot.className = "map_dot";
            dot.tabIndex = -1;
            dot.setAttribute("aria-label", "Map " + (j + 1) + ": " + (item.map.name || "Untitled"));
            if (j === i) {
                dot.setAttribute("aria-current", "true");
                dot.tabIndex = 0;
            }
            dot.onclick = e => { if (e.detail === 0) this.slideTo(j); };  // Enter or Space; taps go through the pointer
            return dot;
        }));
        this.carouselSync();
    }

    // The slide for the map k places from the shown one (k = 0 is the shown one).
    addSlide(k) {
        if (this.slides.has(k)) return;
        const list = this.slideList, j = this.slideIndex + k, n = list.length;
        const item = k === 0 ? this.customMap : list[j]?.map;
        if (!item) return;
        const el = document.createElement("div"), name = document.createElement("b"), info = document.createElement("small");
        const thumb = document.createElement("div");
        el.className = "map_slide" + (k ? " side" : "");
        if (k) {
            el.style.transform = `translateX(calc(${k * 100}% + ${k * 24}px))`;
            el.setAttribute("aria-hidden", "true");
        }
        name.textContent = item.name || "Untitled map";
        info.textContent = (item.width ?? item.size) + "×" + item.size + (j < 0 ? "" : " · " + (j + 1) + " of " + n)
            + (!k && this.tab === "mine" && !n ? " · no maps of yours yet" : "");
        thumb.className = "map_slide_thumb";
        thumb.append(MapEditor.thumbnail(item, 84));
        el.append(name, info, thumb);
        document.getElementById("map_strip").appendChild(el);
        this.slides.set(k, el);
    }

    // The carousel (his ask, 2026-12-05: "should feel like the iphone photos app... click and drag to different maps"):
    // the map follows the finger 1:1, stretches like a rubber band past the first or last, and settles on a soft
    // spring. A quick flick moves one map however short it is; a slow drag moves only past halfway. Swipes, arrow keys
    // and the dots all go through slideTo, so they move the same way (his ask: "if i click 2 away, it should go 2
    // right"), and the amber dot and the row of dots move with the map frame by frame, even under a finger ("at the
    // same time as the map sliding").
    wireCarousel() {
        const box = document.getElementById("map_carousel"), strip = document.getElementById("map_strip"), GAP = 24, PITCH = 18;
        const dots = document.getElementById("map_dots");
        this.dotRow = document.createElement("div");
        this.dotRow.className = "map_dot_row";
        const mark = document.createElement("span");
        mark.className = "map_dot_mark";
        mark.setAttribute("aria-hidden", "true");
        dots.append(this.dotRow, mark);
        let drag = null, anim = 0, x = 0, vel = 0, goal = 0, last = 0;
        const span = () => box.clientWidth + GAP;
        // Where the carousel is, in maps: 3.4 is four tenths of the way from the 4th map to the 5th.
        const syncDots = () => {
            const n = this.slideList?.length || 0, i = this.slideIndex;
            mark.hidden = i < 0 || n < 2;
            if (mark.hidden) return;
            const at = i - x / span(), slots = Math.min(n, 7);
            const shift = n > 7 ? -(Math.max(3, Math.min(n - 4, at)) - 3) * PITCH : 0;
            this.dotRow.style.transform = shift ? "translateX(" + shift + "px)" : "";
            mark.style.left = at * PITCH + 8 + shift + "px";
            // Dots at the edge shrink as they slide out, when more wait beyond them (like iOS page dots).
            const more = {left: shift < -0.5, right: shift > -(n - slots) * PITCH + 0.5};
            [...this.dotRow.children].forEach((dot, j) => {
                const q = j + shift / PITCH;
                let f = 1;
                if (more.left && q < 1) f = 0.45 + 0.55 * q;
                if (more.right && q > slots - 2) f = Math.min(f, 0.45 + 0.55 * (slots - 1 - q));
                f = Math.max(0, Math.min(1, f));
                dot.style.transform = f < 1 ? "scale(" + f.toFixed(3) + ")" : "";
                dot.style.opacity = f < 1 ? f.toFixed(3) : "";
            });
        };
        const place = to => {
            x = to;
            strip.style.transform = x ? "translateX(" + x + "px)" : "";
            syncDots();
        };
        this.carouselSync = () => {
            if (anim) for (const k of between(this.slideIndex, this.slideTarget)) this.addSlide(k);
            place(x);
        };
        function* between(i, target) {
            for (let j = Math.min(i, target); j <= Math.max(i, target); j++) yield j - i;
        }
        const ends = () => {
            const list = this.slideList || [], i = this.slideIndex ?? -1;
            return {list, i, prev: i > 0, next: i >= 0 && i < list.length - 1};
        };
        // Photos' rubber band: the further past the end, the less it gives.
        const band = (dx, d) => Math.sign(dx) * (1 - 1 / (Math.abs(dx) * 0.55 / d + 1)) * d;
        // The spring: the same one for a swipe, a key or a dot, retargeted mid-slide if another comes in.
        const step = now => {
            const dt = Math.min(0.032, (now - last) / 1000), k = 210, c = 2 * Math.sqrt(k) * 0.9;
            last = now;
            vel += (-k * (x - goal) - c * vel) * dt;
            place(x + vel * dt);
            if (Math.abs(x - goal) > 0.5 || Math.abs(vel) > 15) {
                anim = requestAnimationFrame(step);
                return;
            }
            anim = 0;
            vel = 0;
            const {list, i} = ends(), target = this.slideTarget;
            x = 0;
            if (target !== i) this.pickAt(list, target);
            else place(0);
        };
        this.slideTo = (target, v = null) => {
            const {list, i} = ends(), n = list.length;
            if (i < 0 || !n) return;
            target = Math.max(0, Math.min(n - 1, target));
            this.slideTarget = target;
            for (const k of between(i, target)) this.addSlide(k);
            goal = (i - target) * span();
            if (v !== null) vel = v * 1000;
            if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
                cancelAnimationFrame(anim);
                anim = 0;
                x = 0;
                if (target !== i) this.pickAt(list, target);
                else place(0);
                return;
            }
            if (!anim) {
                last = performance.now();
                anim = requestAnimationFrame(step);
            }
        };
        // Grabbing a moving carousel stops it on the nearest map.
        const hold = () => {
            if (!anim) return;
            cancelAnimationFrame(anim);
            anim = 0;
            vel = 0;
            const {list, i} = ends(), m = Math.round(x / span());
            if (!m) return;
            x -= m * span();
            this.pickAt(list, i - m);
        };
        box.onpointerdown = e => {
            if (e.button !== 0) return;
            const held = !!anim;  // a press that stops a moving carousel is not a tap
            hold();
            drag = {id: e.pointerId, x0: e.clientX, base: x, moved: false, held, samples: [[e.timeStamp, e.clientX]]};
        };
        box.onpointermove = e => {
            if (!drag || e.pointerId !== drag.id) return;
            if (!drag.moved) {
                if (Math.abs(e.clientX - drag.x0) < 4) return;
                drag.moved = true;
                try { box.setPointerCapture(e.pointerId); } catch (err) { /* a pointer that is already gone */ }
            }
            const raw = drag.base + e.clientX - drag.x0, {prev, next} = ends(), d = span();
            place(raw > 0 && !prev || raw < 0 && !next ? band(raw, d) : Math.max(-d, Math.min(d, raw)));
            drag.samples.push([e.timeStamp, e.clientX]);
            while (drag.samples.length > 2 && e.timeStamp - drag.samples[0][0] > 100) drag.samples.shift();
        };
        const release = cancel => e => {
            if (!drag || e.pointerId !== drag.id) return;
            const {samples, moved, held} = drag, [t0, x0] = samples[0], [t1, x1] = samples.at(-1);
            drag = null;
            // A press that never moved is a tap: it opens the Maps page with this map picked out (his ask, 2026-12-05: "if you
            // click the map here.. it should take you to the map editor"). A drag still slides between maps.
            if (!cancel && !moved && !held && e.target.closest?.(".map_slide:not(.side)")) {
                place(0);
                this.openPage({map: this.customMap});
                return;
            }
            const v = !cancel && t1 > t0 ? (x1 - x0) / (t1 - t0) : 0, {i, prev, next} = ends();
            let dir = Math.abs(v) > 0.3 ? Math.sign(v) : Math.abs(x) > span() / 2 ? Math.sign(x) : 0;
            if (cancel || dir > 0 && !prev || dir < 0 && !next) dir = 0;
            this.slideTo(i - dir, v);
        };
        box.onpointerup = release(false);
        box.onpointercancel = release(true);
        box.addEventListener("keydown", e => {
            if (e.key === "Enter" && this.customMap) this.openPage({map: this.customMap});
        });
        // Left and Right go through the maps whenever the panel shows (his ask, 2026-12-05: "left right arrow keys should
        // go left and right on these maps"), except in a text field, on a slider that uses them, in the editor, or while
        // a game is being reviewed (its arrows step through moves). Quick presses add up.
        document.addEventListener("keydown", e => {
            const dir = {ArrowLeft: -1, ArrowRight: 1}[e.key];
            if (!dir || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
            const panel = document.getElementById("map_custom");
            if (panel.hidden || !panel.offsetParent || this.editor.open || this.view.analysis?.positions) return;
            if (e.target.closest?.("input, textarea, select, [contenteditable], .slide_track, dialog")) return;
            e.preventDefault();
            this.slideTo((anim ? this.slideTarget : this.slideIndex) + dir);
        });
        // The dots (his asks, 2026-12-05: "the same slider feel as the other stuff", "if i click 2 away, it should go 2
        // right"): a tap slides to that map; dragging along them scrubs one map per dot's width.
        let scrub = null;
        dots.onpointerdown = e => {
            if (e.button !== 0 || dots.hidden) return;
            scrub = {id: e.pointerId, x0: e.clientX, from: anim ? this.slideTarget : this.slideIndex, moved: false};
            try { dots.setPointerCapture(e.pointerId); } catch (err) { /* a pointer that is already gone */ }
        };
        dots.onpointermove = e => {
            if (!scrub || e.pointerId !== scrub.id) return;
            const dx = e.clientX - scrub.x0;
            if (!scrub.moved && Math.abs(dx) < 5) return;
            scrub.moved = true;
            this.slideTo(scrub.from + Math.round(dx / PITCH));
        };
        dots.onpointerup = e => {
            if (!scrub || e.pointerId !== scrub.id) return;
            if (!scrub.moved) this.slideTo(Math.floor((e.clientX - this.dotRow.getBoundingClientRect().left + 1) / PITCH));
            scrub = null;
        };
        dots.onpointercancel = () => { scrub = null; };
    }

    load() {
        this.select(this.choice, false);
        this.importLink();
        window.addEventListener("hashchange", () => this.importLink());
    }

    static entry({id, map, private: hidden, at}) {
        return {id, map: QMaps.clean(map), ...(hidden && {private: true}), ...(at && {at})};
    }

    static gone() {
        try { return JSON.parse(localStorage.getItem("quoridorMapsGone") || "[]"); } catch (e) { return []; }
    }

    static setGone(ids) {
        try { localStorage.setItem("quoridorMapsGone", JSON.stringify([...new Set(ids)])); } catch (e) { /* storage blocked */ }
    }

    // Maps from a linked device. The newer copy of a map wins, and a delete on either device holds.
    merge(items, gone) {
        const deleted = new Set([...MapEditor.gone(), ...gone]), before = JSON.stringify(this.saved);
        for (const item of items) {
            let ok = false;
            try { ok = !!item.id && !QMaps.problem(item.map); } catch (e) { /* unreadable */ }
            if (!ok) continue;
            const i = this.saved.findIndex(m => m.id === item.id);
            if (i < 0) this.saved.push(MapEditor.entry(item));
            else if ((item.at || 0) > (this.saved[i].at || 0)) this.saved[i] = MapEditor.entry(item);
        }
        this.saved = this.saved.filter(m => !deleted.has(m.id));
        MapEditor.setGone(deleted);
        if (JSON.stringify(this.saved) === before) return;
        if (deleted.has(this.choice)) this.select(null);
        else this.persist();
        if (!this.list.hidden && !this.editor.open) this.showList(this.tab);
    }

    // His maps must not get lost (2026-12-03). They live in this browser, so ask it to keep this site's storage
    // when space runs low, and send a backup copy with the games (recorder.js backupMaps).
    persist() {
        try {
            const maps = [...this.saved, ...this.unreadable];
            const savedFour = maps.filter(item => item?.map?.players === 4);
            const saved = maps.filter(item => item?.map?.players !== 4);
            const fourPick = this.publicPick?.players === 4 ? this.publicPick : undefined;
            const publicPick = this.choice === "public" && !fourPick ? this.publicPick : undefined;
            const previous = GameRecorder.mapStore(true);
            const staged = new Map([...previous.saved, ...savedFour].map(item => [item.id, item]));
            // Copy four-seat maps out first. Keep previous four-seat copies until two-seat saves succeed.
            if (staged.size || fourPick || previous.publicPick) {
                GameRecorder.writeMapStore(true, {saved: [...staged.values()], publicPick: fourPick});
            }
            GameRecorder.writeMapStore(false, {saved, choice: this.choice === MapEditor.EMPTY ? null : this.choice,
                modes: this.modes, fourMode: this.fourMode, fourModes: this.fourModes, publicPick});
            if (staged.size !== savedFour.length) GameRecorder.writeMapStore(true, {saved: savedFour, publicPick: fourPick});
        } catch (e) { /* storage blocked */ }
        this.publish();
        this.view.controller?.recorder?.backupMaps();
        if (this.saved.length) navigator.storage?.persist?.().catch(() => {});
    }

    // Maps are public unless switched to private in the editor (his ask, 2026-12-04: "make my maps public for now",
    // "then have an option to make them private", "i wanna play the maps from my pc on my phone"). Every change sends
    // this browser's maps to the game server (recorder.js REMOTE_GAMES). Private ones go too, flagged, so none is ever
    // lost (his rule, 2026-12-05: "make sure any map created never gets deleted"); the server keeps them off the public
    // list. Nothing is sent while "Send my games" is off.
    publish() {
        // Maps saved while testing on a dev server stay out of the public list.
        if (location.protocol === "file:" || typeof REMOTE_GAMES === "undefined" || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return;
        if (!GameRecorder.sharing()) return;
        const maps = this.saved.map(({id, map, private: hidden}) => hidden ? {id, map, private: true} : {id, map});
        const body = JSON.stringify({guest: GameRecorder.guest(), maps});
        let sent = null;
        try { sent = localStorage.getItem("quoridorMapsPublishedFour"); } catch (e) { /* storage blocked */ }
        if (body === sent || body === this.publishing || sent === null && !maps.length) return;
        this.publishing = body;
        fetch(REMOTE_GAMES + "maps?seats=4", {method: "POST", headers: {"Content-Type": "application/json"}, body})
            .then(r => { if (r.ok) localStorage.setItem("quoridorMapsPublishedFour", body); })
            .catch(() => {})
            .finally(() => { if (this.publishing === body) this.publishing = null; });
    }

    // Everyone's public maps, newest first. Ones you already have are listed too, marked "in My maps" (his question,
    // 2026-12-04: "why don't my maps show up under public?"), and Play uses your copy.
    async showPublic(rows) {
        const status = this.list.querySelector(".map_status");
        status.textContent = "Loading public maps…";
        let maps = [], failed = false;
        try {
            const r = await fetch(this.publicMapsUrl(), {cache: "no-store"});
            maps = (await r.json()).maps || [];
        } catch (e) {
            failed = true;
        }
        if (this.tab !== "public") return;
        status.textContent = failed ? "Couldn't load other players' maps. Check your connection." : "";
        // The built-in maps lead the list (Corner run, his pick, 2026-12-04).
        const shown = QMaps.SAMPLES.map(map => QMaps.clean(map));
        for (const {map} of maps) {
            let clean;
            try { clean = QMaps.clean(map); if (QMaps.problem(clean)) continue; } catch (e) { continue; }
            if (QMaps.findIdentical(shown, clean) >= 0) continue;
            shown.push(clean);
        }
        if (!shown.length) status.textContent = "No public maps yet.";
        // Playing one keeps a private copy in My maps, so it plays offline and isn't published twice.
        for (const map of shown) {
            if (map.players === 4 && !this.view.labs) continue;
            const mine = this.saved[QMaps.findIdentical(this.saved.map(item => item.map), map)];
            const row = this.row(map, () => {
                if (mine) this.select(mine.id);
                else {
                    const id = this.keep(map);
                    const item = this.saved.find(entry => entry.id === id);
                    if (item.map === map) item.private = true;
                    this.select(id);
                }
                this.closeList();
            // Your own maps can be edited from here too (2026-12-05), since his public map is where he looks for it. Someone
            // else's is edited as a copy, kept private until you switch it (coordinator's brief, 2026-12-05).
            }, mine ? () => this.edit(mine.id, mine.map) : () => this.edit(null, map, true), map, mine ? "Edit" : "Edit a copy",
            mine ? "In My maps" : null);
            rows.appendChild(row);
        }
    }

    publicMapsUrl() {
        return REMOTE_GAMES + (this.view.labs ? "maps?seats=4" : "maps");
    }

    // A map has two pieces, White (its bottom start, as drawn) and Black, and White always moves first (his calls,
    // 2026-12-05: "neither player has a 'side'", "white goes first i believe"). Playing Black turns the map around. A side 1/2 picker
    // was cut on 12/03 as one control too many (his call). Old games played from side 2 still replay.
    select(id, switchMode = true) {
        const pickedMap = id === "public" ? this.publicPick : this.saved.find(item => item.id === id)?.map;
        if (pickedMap?.players === 4 && this.view.labs) {
            this.view.selectFourMap(pickedMap);
            this.persist();
            return;
        }
        this.choice = id;
        const saved = this.customMap;
        const empty = id === MapEditor.EMPTY;
        if (switchMode && this.view.setupType === "local-four") this.view.selectGameType(this.view.labs ? "local-two" : "bot");
        if (!saved && !empty && !MapEditor.MODES.some(m => m.id && m.id === id)) this.choice = null;
        this.view.setStartable(!empty);
        // Standard | Center | Custom maps on New game itself (his ask, 2026-12-05: "merge 'Game modes' to the maps bar"),
        // with each mode's size beside Size. Custom maps opens its panel under the row.
        const picked = saved || empty ? "custom" : this.modeKey();
        if (this.savedMap) {
            this.lastCustom = this.choice;
            this.tab = "mine";
            try { localStorage.setItem("quoridorLastMap", this.choice); } catch (e) { /* storage blocked */ }
        }
        this.renderSlider(this.modeIndex());
        this.renderSize(picked === "custom" ? null : picked);
        // A saved map brings its own fence counts; Escape starts unlimited; the other modes use his usual starting fences.
        if (saved) {
            const {walls} = saved;
            this.view.fences = {human: walls.bottom, bot: walls.top};
        } else {
            this.view.fences = picked === "escape" ? this.view.escapeFences : this.view.standardFences;
        }
        this.view.fencesSame = this.view.fences.human === this.view.fences.bot;
        this.view.renderFencePicker();
        this.renderCustom();
        this.view.previewMap();
        this.persist();
    }

    renderSlider(at) {
        this.slider.set(at);
    }

    // Size and Square for the picked game mode, folded under New game's Size button. A custom map brings its own size.
    renderSize(key) {
        const rule = document.getElementById("map_rule");
        this.sizeRow.hidden = !key;  // a custom map brings its own size
        rule.textContent = key && key !== "standard" ? MapEditor.MODES.find(m => m.key === key).rule : "";
        if (!key) {
            this.sizeRow.closeSetting?.();
            return;
        }
        const mode = MapEditor.MODES.find(m => m.key === key), size = this.activeModes()[key];
        this.sizeKey = key;
        this.sizeRow.classList.toggle("split", !!size.split);
        this.showSize(size);
        this.sizeFold.replaceChildren(...this.sizeControls(mode));
    }

    // While the Map row is held, the rows under it follow the choice under the finger, like the board does (his ask,
    // 2026-12-06: "the part below it doesn't update until you let go... make it update while you're holding it").
    // Text only: letting go runs select(), which sets the real values; going back to the picked one restores them.
    previewRows(at) {
        const modes = MapEditor.MODES, picked = at === this.slider.at;
        const map = at < modes.length ? null : picked ? this.customMap : this.customMap || this.firstCustom();
        const key = at < modes.length ? modes[at].key : null;
        const rule = document.getElementById("map_rule");
        this.sizeRow.hidden = at >= modes.length;
        rule.textContent = key && key !== "standard" ? modes[at].rule : "";
        if (key) this.showSize(picked ? this.modes[this.sizeKey ?? key] : this.modes[key]);
        const view = this.view;
        const fences = picked ? view.fences : map ? {human: map.walls?.bottom, bot: map.walls?.top}
            : key === "escape" ? view.escapeFences : key ? view.standardFences : view.fences;
        if (fences?.human === undefined) return;  // an empty My maps: keep what is shown
        View.showTyped(document.getElementById("ng_fences_w"), View.fenceLabel(fences.human));
        View.showTyped(document.getElementById("ng_fences_b"), View.fenceLabel(fences.bot));
    }

    showSize(size) {
        View.showTyped(document.getElementById("ng_size_w"), String(size.w));
        View.showTyped(document.getElementById("ng_size_h"), String(size.h));
    }

    setSize(dim, n) {
        const size = this.activeModes()[this.sizeKey];
        if (!size) return;
        const oldW = size.w, oldH = size.h;
        if (size.split) size[dim] = n;
        else size.w = size.h = n;
        if (this.isFourSetup()) this.view.scaleFourFences(this.sizeKey, oldH, oldW, size.h, size.w);
        this.persist();
        this.renderSize(this.sizeKey);
        this.view.previewMap();
    }

    // Opens on the page last shown, or My maps once there are any.
    showList(tab = this.tab ?? (this.saved.length ? "mine" : "public")) {
        this.tab = tab;
        this.tabs.set(tab === "public" ? 1 : 0);
        const rows = document.getElementById("map_rows");
        rows.replaceChildren();
        this.list.querySelector(".map_status").textContent = "";
        const visible = this.saved.filter(item => this.view.labs || item.map.players !== 4);
        if (tab === "mine" && !visible.length) {
            const note = document.createElement("p");
            note.className = "map_list_empty";
            note.textContent = "Maps you save show up here. Tap New map to make one.";
            rows.appendChild(note);
        }
        if (tab === "public") this.showPublic(rows);
        else for (const {id, map} of visible) {
            const play = () => {
                this.select(id);
                this.closeList();
            };
            // Play is the usual tap. Edit opens the editor, which holds Share and Delete too (his ask, 2026-12-03), and
            // Save writes over the map, keeping its id, so its public copy updates in place too.
            const edit = this.saved.some(item => item.id === id) ? () => this.edit(id, map) : null;
            rows.appendChild(this.row(map, play, edit, id === null ? {} : map, "Edit", this.privacyFlip(id)));
        }
        if (this.list.hidden) {
            this.main.hidden = true;
            this.list.hidden = false;
            this.list.closest(".card").scrollTop = 0;
        }
    }

    // "Public" or "Private" under a map's name in My maps; a tap flips it and publishes (his asks, 2026-12-05: "these should
    // also say public somewhere small", so he can sort his maps without opening each one).
    privacyFlip(id) {
        const button = document.createElement("button"), item = this.saved.find(entry => entry.id === id);
        button.type = "button";
        button.className = "map_privacy_flip";
        const show = () => {
            button.textContent = item.private ? "Private" : "Public";
            button.setAttribute("aria-label", (item.private ? "Private" : "Public") + ": tap to make it " + (item.private ? "public" : "private"));
        };
        show();
        button.onclick = e => {
            e.stopPropagation();
            if (item.private) delete item.private;
            else item.private = true;
            item.at = Date.now();  // so a linked device takes the change, and a private map stays private there
            show();
            this.persist();
        };
        return button;
    }

    row(map, play, edit = null, picture = map, editLabel = "Edit", note = null) {
        const row = document.createElement("div"), name = document.createElement("div");
        row.className = "map_list_row";
        // Pointing at a row (or tabbing to it) shows that map on the big board; leaving the list puts the picked
        // map back (his ask, 2026-12-04). Only where there is a pointer that hovers: a tap still just picks.
        row.picture = picture;
        const preview = () => { if (MapEditor.canHover()) this.view.previewMap(Object.keys(row.picture).length ? row.picture : null); };
        row.addEventListener("mouseenter", preview);
        row.addEventListener("focusin", preview);
        // A fixed box, so every name starts in the same column however narrow the map (his screenshot, 2026-12-05).
        const thumb = document.createElement("div");
        thumb.className = "map_thumb_box";
        thumb.appendChild(MapEditor.thumbnail(picture, 56));
        row.appendChild(thumb);
        // The name on line 1; Public / Private or "In My maps" on a small line under it (his ask: "on the line below").
        name.className = "map_list_name";
        const title = document.createElement("span");
        title.className = "map_list_title";
        title.textContent = map.name + (map.players === 4 ? " · 4 players" : "");
        name.appendChild(title);
        if (note) {
            const sub = typeof note === "string" ? document.createElement("small") : note;
            if (typeof note === "string") sub.textContent = note;
            sub.classList.add("map_list_sub");
            name.appendChild(sub);
        }
        row.appendChild(name);
        const actions = document.createElement("div");
        actions.className = "map_list_actions";
        const add = (label, action) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "secondary_button";
            button.textContent = label;
            button.setAttribute("aria-label", label + " " + map.name);
            button.onclick = action;
            actions.appendChild(button);
            return button;
        };
        // One game at a time: while one is on, the page edits maps but doesn't pick one to play.
        if (!this.view.gameOn()) add("Play", play);
        let editButton = null;
        if (edit) {
            // A word, not "⋯" (his ask, 2026-12-05: "there needs to be a way to edit your maps after you make one").
            editButton = add(editLabel, edit);
            actions.classList.add("with_more");
        }
        row.appendChild(actions);
        // The map the page was opened for is picked out, its Edit one tap away.
        if (this.chosen && QMaps.findIdentical([this.chosen], map) === 0) {
            row.classList.add("chosen");
            requestAnimationFrame(() => {
                row.scrollIntoView({block: "nearest"});
                (editButton || actions.firstChild)?.focus({preventScroll: true});
            });
        }
        return row;
    }

    static canHover() {
        return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    }

    static MODES = [
        {id: null, key: "standard", label: "Standard", name: "Standard", rule: "First to the far side wins", sizes: QMaps.SIZES},
        {id: "mode-center", key: "center", label: "Center", name: "Control the center", rule: "First to the center square wins", sizes: QMaps.SIZES},
        {id: "mode-escape", key: "escape", label: "Escape", name: "Escape", rule: "First to any edge wins", sizes: QMaps.EVEN_SIZES},
    ];

    // One size slider, 5x5 to 19x19 (his ask, 2026-12-04: "have a slider going from 5x5-19x19, then have an option to
    // disconnect the 2 if you want"). Unticking Square gives width and height a slider each. The board beside New
    // game shows the size as it changes.
    sizeControls(mode) {
        const size = this.activeModes()[mode.key], parts = [];
        const sliders = size.split ? [["w", "Width"], ["h", "Height"]] : [["wh", "Size"]];
        for (const [dim, label] of sliders) {
            const box = document.createElement("div"), name = document.createElement("span");
            const input = document.createElement("input"), out = document.createElement("output");
            box.className = "ng_size_slider";
            name.className = "ng_size_dim";
            name.textContent = dim === "wh" ? "" : label[0];
            Object.assign(input, {type: "range", min: mode.sizes[0], max: mode.sizes.at(-1), step: mode.sizes[1] - mode.sizes[0],
                value: dim === "h" ? size.h : size.w});
            input.setAttribute("aria-label", mode.name + " " + label.toLowerCase());
            const show = () => this.showSize(size);
            show();
            View.smoothRange(input, n => {
                const oldW = size.w, oldH = size.h;
                if (dim === "wh") size.w = size.h = n;
                else size[dim] = n;
                show();
                if (this.isFourSetup()) this.view.scaleFourFences(mode.key, oldH, oldW, size.h, size.w);
                this.view.previewMap();
            });
            input.addEventListener("change", () => this.persist());
            if (name.textContent) box.append(name);
            box.append(input);
            parts.push(box);
        }
        const square = document.createElement("label"), tick = document.createElement("input");
        square.className = "map_mode_square";
        tick.type = "checkbox";
        tick.checked = !size.split;
        tick.onchange = () => {
            const oldW = size.w, oldH = size.h;
            size.split = !tick.checked;
            if (!size.split) size.h = size.w;
            if (this.isFourSetup()) this.view.scaleFourFences(mode.key, oldH, oldW, size.h, size.w);
            this.persist();
            this.renderSize(mode.key);
            this.view.previewMap();
            this.sizeFold.querySelector(".map_mode_square input").focus();
        };
        square.append(tick, "Square");
        parts.push(square);
        return parts;
    }

    // The Maps page (his asks, 2026-12-05: the map editor page "i never meant for it to get removed", reached from the rail,
    // Custom's Map editor button, a tap on the shown map, and the empty My maps card). It is a page of the New game card.
    openPage({map = null, create = false} = {}) {
        this.view.showMapsPage();
        this.chosen = map;
        const mine = map && QMaps.findIdentical(this.saved.map(item => item.map), map) >= 0;
        this.showList(create || mine ? "mine" : map ? "public" : undefined);
        if (create) this.edit();
    }

    // back: the page's own Back button, which returns to a game in progress if there is one.
    closeList(back = false) {
        const wasOpen = !this.list.hidden;
        this.chosen = null;
        this.list.hidden = true;
        this.main.hidden = false;
        if (this.isFourSetup()) this.syncSetup();
        else this.renderSlider(this.modeIndex());  // Back without a pick
        if (back && this.view.gameOn()) this.view.showGame();
        else if (wasOpen) this.view.previewMap();
    }

    // A small picture of a map for the list, so you can see it before you play (his ask, 2026-12-03).
    static thumbnail(map, side = 72) {
        const m = QMaps.clean(map), {size, width = size} = m, scale = window.devicePixelRatio || 1;
        const step = side / Math.max(size, width), gap = Math.max(1, step * 0.14), cell = step - gap;
        const canvas = document.createElement("canvas");
        canvas.className = "map_thumb";
        canvas.width = Math.round(step * width * scale);
        canvas.height = Math.round(step * size * scale);
        canvas.style.width = step * width + "px";
        canvas.style.height = step * size + "px";
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", "Preview of " + (map.name || "the standard board"));
        const ctx = canvas.getContext("2d"), css = getComputedStyle(document.documentElement);
        const color = name => css.getPropertyValue(name).trim();
        ctx.scale(canvas.width / (step * width), canvas.height / (step * size));
        ctx.fillStyle = color("--groove");
        ctx.fillRect(0, 0, step * width, step * size);
        const key = ([r, c]) => r * width + c;
        const barriers = new Set(m.barriers.map(key));
        const mine = new Set(m.goals.bottom.map(key)), theirs = new Set(m.goals.top.map(key));
        const four = m.players === 4;
        const sides = four ? FourPlayerGame.sides : ["bottom", "top"];
        const fills = four ? ["--pawn-light", "--pawn-green", "--pawn-dark", "--pawn-blue"] : ["--pawn-light", "--pawn-dark"];
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < width; c++) {
                const k = r * width + c;
                ctx.fillStyle = color(barriers.has(k) ? "--barrier" : !four && mine.has(k) ? "--goal-light"
                    : !four && theirs.has(k) ? "--goal-dark" : "--cell");
                ctx.fillRect(c * step + gap / 2, r * step + gap / 2, cell, cell);
            }
        }
        if (four) {
            const probe = document.createElement("span");
            probe.style.display = "none";
            (document.querySelector(".app") ?? document.body).appendChild(probe);  // the tints are set on .app
            const goalFills = [0, 1, 2, 3].map(i => {
                probe.style.backgroundColor = `var(--four-goal-${i})`;
                return getComputedStyle(probe).backgroundColor;
            });
            probe.remove();
            const pairs = {"01": [0, 1, false], "02": [0, 2, false], "03": [0, 3, true], "12": [1, 2, true], "13": [3, 1, false], "23": [3, 2, false]};
            for (const [pos, seats] of View.fourGoalSeats(sides.map(side => m.goals[side]))) {
                const [r, c] = pos.split(",").map(Number);
                if (barriers.has(r * width + c)) continue;
                seats.sort((a, b) => a - b);
                const x = c * step + gap / 2, y = r * step + gap / 2;
                if (seats.length === 1) {
                    ctx.fillStyle = goalFills[seats[0]];
                    ctx.fillRect(x, y, cell, cell);
                } else if (seats.length === 2) {
                    const [first, second, backslash] = pairs[seats.join("")];
                    ctx.fillStyle = goalFills[first];
                    ctx.fillRect(x, y, cell, cell);
                    ctx.fillStyle = goalFills[second];
                    ctx.beginPath();
                    if (backslash) { ctx.moveTo(x, y); ctx.lineTo(x, y + cell); ctx.lineTo(x + cell, y + cell); }
                    else { ctx.moveTo(x + cell, y); ctx.lineTo(x + cell, y + cell); ctx.lineTo(x, y + cell); }
                    ctx.closePath();
                    ctx.fill();
                } else {
                    const startDeg = seats.length === 4 ? -45 : seats.join("") === "123" ? 0 : -60;
                    const sweep = (2 * Math.PI) / seats.length, cx = x + cell / 2, cy = y + cell / 2;
                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(x, y, cell, cell);
                    ctx.clip();
                    seats.forEach((seat, idx) => {
                        const a0 = (startDeg - 90) * Math.PI / 180 + idx * sweep;
                        ctx.beginPath();
                        ctx.moveTo(cx, cy);
                        ctx.arc(cx, cy, cell, a0, a0 + sweep);
                        ctx.closePath();
                        ctx.fillStyle = goalFills[seat];
                        ctx.fill();
                    });
                    ctx.restore();
                }
            }
        }
        ctx.fillStyle = color("--map-wall");
        for (const [t, r, c] of m.fences) {
            if (t === "h") ctx.fillRect(c * step + gap / 2, (r + 1) * step - gap / 2, 2 * step - gap, gap);
            else ctx.fillRect((c + 1) * step - gap / 2, r * step + gap / 2, gap, 2 * step - gap);
        }
        for (const [i, side] of sides.entries()) {
            const [r, c] = m[side];
            ctx.fillStyle = color(fills[i]);
            ctx.beginPath();
            ctx.arc((c + 0.5) * step, (r + 0.5) * step, cell * 0.38, 0, 2 * Math.PI);
            ctx.fill();
        }
        return canvas;
    }

    // copy: someone else's public map, saved as a new map of yours.
    edit(id = null, map = {}, copy = false) {
        this.editing = id;
        this.draft = QMaps.clean(map);
        this.done = [];    // drafts before each change, for Undo (his ask, 2026-12-03)
        this.undone = [];  // drafts Undo stepped back from, for Redo
        this.name.value = map.name || "";
        const known = this.saved.some(m => m.id === id);
        if (copy) this.name.value = "Copy of " + (map.name || "a map");
        this.startName = this.name.value;
        this.untitled = known ? "Untitled map" : "New map";
        this.showTitle();
        this.closePanels();
        this.editor.querySelector(".map_status").textContent = "";
        this.seatPicker.set(0);
        this.selectTool("fence");
        this.renderDraft();
        this.disarmDelete();
        this.deleteButton.hidden = !this.saved.some(m => m.id === id);
        this.setPublic(copy ? false : !this.saved.find(m => m.id === id)?.private);
        this.playButton.hidden = this.view.gameOn();  // one game at a time
        this.returnToList = true;
        this.editor.show();
    }

    // A rail place leaves the editor without going back to the map list.
    setPublic(on) {
        this.isPublic = on;
        this.privacy.set(on ? 0 : 1);
        document.getElementById("map_privacy_hint").textContent = on ? "Anyone can find and play it" : "Only you see it";
    }

    leave() {
        if (!this.editor.open) return;
        this.returnToList = false;
        this.editor.close();
    }

    selectTool(tool) {
        this.board.dataset.tool = tool;
        // One plain line per tool (first-visitor review: "Barrier" and the goal tools were jargon, and a goal tap on a
        // goal removed it with no hint).
        document.getElementById("map_tool_hint").textContent = MapEditor.TOOL_HINTS[tool] ||
            (tool === "seat-start" ? "Tap a square for this seat’s start."
                : tool === "seat-goals" ? "Tap or drag to add or remove this seat’s goal squares." : "");
        for (const button of this.tools) {
            const selected = button.dataset.tool === tool;
            button.classList.toggle("selected", selected);
            button.setAttribute("aria-pressed", selected);
        }
    }

    // Call before each change to the draft. A new change clears Redo.
    remember() {
        this.done.push(structuredClone(this.draft));
        this.undone = [];
    }

    // Undo moves a draft from done to undone; Redo is the same move the other way.
    undo(to, from) {
        if (!from.length) return;
        to.push(structuredClone(this.draft));
        this.draft = from.pop();
        this.renderDraft();
    }

    // The board is rebuilt after each change, so the cell is found from the pointer's spot, not the event target.
    editBoard(e) {
        const stroke = this.stroke;
        const cell = e.slot || document.elementFromPoint(e.clientX, e.clientY)?.closest("td");
        if (!cell || !this.board.contains(cell)) return;
        const row = cell.parentElement.rowIndex, col = cell.cellIndex, tool = this.board.dataset.tool;
        if (stroke.last === row + "," + col) return;
        const first = stroke.last === null;
        stroke.last = row + "," + col;
        const before = structuredClone(this.draft);
        // With Fence, a tap or drag near a square's edge counts as the groove beside it, since the grooves are thin.
        if (row % 2 === 0 && col % 2 === 0 && tool === "fence") {
            const box = cell.getBoundingClientRect(), fx = (e.clientX - box.left) / box.width, fy = (e.clientY - box.top) / box.height;
            const dy = Math.min(fy, 1 - fy), dx = Math.min(fx, 1 - fx), r = row / 2, c = col / 2;
            const {size, width = size} = this.draft;
            if (Math.min(dx, dy) > 0.3) return;
            let slot = null;
            const tries = dy <= dx
                ? (fx >= 0.5 ? [c, c - 1] : [c - 1, c]).map(j => [2 * (fy < 0.5 ? r - 1 : r) + 1, 2 * j])
                : (fy >= 0.5 ? [r, r - 1] : [r - 1, r]).map(i => [2 * i, 2 * (fx < 0.5 ? c - 1 : c) + 1]);
            for (const [rr, cc] of tries) {
                const td = rr >= 0 && cc >= 0 && rr < 2 * size - 1 && cc < 2 * width - 1 && this.board.rows[rr]?.cells[cc];
                if (td?.classList.contains("wall_slot")) { slot = td; break; }
            }
            if (!slot) return;
            return this.editBoard({clientX: 0, clientY: 0, slot});
        }
        if (row % 2 === 0 && col % 2 === 0) {
            const square = [row / 2, col / 2];
            const atSquare = ([r, c]) => r === square[0] && c === square[1];
            // The first square of a stroke decides whether the stroke adds or removes, so a drag never flickers.
            const toggle = list => {
                const i = list.findIndex(atSquare);
                stroke.adding ??= i < 0;
                if (i >= 0 && !stroke.adding) list.splice(i, 1);
                else if (i < 0 && stroke.adding) list.push(square);
            };
            const clearBarrier = () => { this.draft.barriers = this.draft.barriers.filter(pos => !atSquare(pos)); };
            const clearGoals = () => {
                for (const side of Object.keys(this.draft.goals)) this.draft.goals[side] = this.draft.goals[side].filter(pos => !atSquare(pos));
            };
            if (tool === "bottom" || tool === "top") this.draft[tool] = square;
            else if (tool === "seat-start") this.draft[FourPlayerGame.sides[this.seatPicker.at]] = square;
            // A square is blocked or a goal, never both: whichever is placed last wins (his ask, 2026-12-07).
            else if (tool === "barriers") {
                toggle(this.draft.barriers);
                if (stroke.adding) clearGoals();
            } else if (tool === "bottom-goals" || tool === "top-goals" || tool === "seat-goals") {
                toggle(this.draft.goals[tool === "seat-goals" ? FourPlayerGame.sides[this.seatPicker.at] : tool === "top-goals" ? "top" : "bottom"]);
                if (stroke.adding) clearBarrier();
            } else if (tool === "erase") {
                clearBarrier();
                clearGoals();
            } else return;
        } else {
            if (!cell.classList.contains("wall_slot") || (tool !== "fence" && tool !== "erase")) return;
            const t = row % 2 ? "h" : "v", r = row >> 1, c = col >> 1;
            const i = this.draft.fences.findIndex(f => f[0] === t && f[1] === r && f[2] === c);
            stroke.adding ??= i < 0 && tool === "fence";
            if (i >= 0 && !stroke.adding) this.draft.fences.splice(i, 1);
            // While dragging, skip a slot that would overlap or cross a fence, so a drag lays a clean line of fences.
            else if (i < 0 && stroke.adding && (first || !this.draft.fences.some(([ft, fr, fc]) =>
                (ft === t && (t === "h" ? fr === r && Math.abs(fc - c) <= 1 : fc === c && Math.abs(fr - r) <= 1)) ||
                (ft !== t && fr === r && fc === c)))) this.draft.fences.push([t, r, c]);
        }
        if (JSON.stringify(before) === JSON.stringify(this.draft)) return;
        this.renderDraft();
    }

    stepSize(axis, dir) {
        const {size, width = size} = this.draft;
        const next = (axis === "width" ? width : size) + dir;
        if (next < QMaps.MIN_SIZE || next > QMaps.MAX_SIZE) return;
        this.remember();
        this.draft = axis === "width" ? QMaps.resize(this.draft, size, next) : QMaps.resize(this.draft, next, width);
        this.renderDraft();
    }

    setFences(side, count) {
        if (this.draft.walls[side] === count) return;
        // One Undo step per slider drag, not one per notch it passed.
        if (this.sliding !== side) this.remember();
        this.sliding = side;
        this.draft.walls[side] = count;
        View.renderFenceStepper(this.steppers[side], this.draft.walls[side]);
    }

    renderDraft() {
        const {size, width = size, barriers, goals} = this.draft;
        View.buildBoard(this.board, size, width);
        const four = this.draft.players === 4;
        this.playerCount.set(Number(four));
        this.seatPicker.el.hidden = !four;
        const tools = document.getElementById("map_tools");
        tools.classList.toggle("four_map_tools", four);
        if (four) tools.dataset.seat = String(this.seatPicker.at);
        else delete tools.dataset.seat;
        for (const button of this.tools) {
            const tool = button.dataset.tool;
            button.hidden = /^(bottom|top)/.test(tool) ? four : tool.startsWith("seat-") && !four;
        }
        if (this.tools.find(button => button.dataset.tool === this.board.dataset.tool)?.hidden) this.selectTool("fence");
        View.markSquares(this.board, barriers, four ? {bottom: [], top: []} : goals);
        View.markFourGoals(this.board, four ? FourPlayerGame.sides.map(side => goals[side]) : [], false, this.view.labs);
        document.getElementById("map_size_read").textContent = width + " \u00d7 " + size;
        for (const [axis, n] of [["width", width], ["height", size]]) {
            const stepper = this.dimensions[axis], [smaller, larger] = stepper.querySelectorAll("button");
            stepper.querySelector("output").textContent = n;
            smaller.disabled = n === QMaps.MIN_SIZE;
            larger.disabled = n === QMaps.MAX_SIZE;
        }
        for (const el of this.board.querySelectorAll(".map_fence, .pawn")) el.remove();
        for (const [t, r, c] of this.draft.fences) View.addWall(this.board, t, r, c, true);
        const sides = four ? FourPlayerGame.sides : ["bottom", "top"];
        for (const [i, side] of sides.entries()) {
            const [r, c] = this.draft[side], pawn = document.createElement("div");
            pawn.className = "pawn pawn" + (four ? [0, 2, 1, 3][i] : i);
            pawn.setAttribute("role", "img");
            pawn.setAttribute("aria-label", View.pawnName(four ? "local-four" : "local-two", i) + " start");
            this.board.rows[r * 2].cells[c * 2].appendChild(pawn);
        }
        for (const [side, stepper] of Object.entries(this.steppers)) {
            stepper.hidden = !sides.includes(side);
            if (!stepper.hidden) View.renderFenceStepper(stepper, this.draft.walls[side]);
        }
        this.barrierFences.checked = this.draft.barrierFences !== false;
        this.undoButton.disabled = !this.done.length;
        this.redoButton.disabled = !this.undone.length;
        this.sliding = null;
        const reason = QMaps.problem(this.draft);
        this.check.textContent = reason ? reason[0].toUpperCase() + reason.slice(1) : "Ready to play";
        this.check.classList.toggle("warning", !!reason);
        for (const button of [this.saveButton, this.playButton, this.shareButton]) button.disabled = !!reason;
    }

    // Which layout: 1 is the default; 2 is the other version for him to try. A link with ?editor=2 (or 1) switches and
    // remembers it (localStorage quoridorEditor).
    static get design() {
        try {
            const asked = new URLSearchParams(location.search).get("editor");
            if (asked === "1" || asked === "2") localStorage.setItem("quoridorEditor", asked);
            return localStorage.getItem("quoridorEditor") === "2" ? "2" : "1";
        } catch (e) { return "1"; }
    }

    wireDesign() {
        const design = MapEditor.design;
        this.editor.dataset.ed = design;
        this.sheet = document.getElementById("map_sheet");
        this.menu = document.getElementById("map_maps_menu");
        this.settingsButton = document.getElementById("map_settings_button");
        this.mapsButton = document.getElementById("map_maps_button");
        // Version 2 names the map right in the header and keeps the size steppers in Settings (its board edges resize).
        if (design === "2") {
            document.getElementById("map_name_head").appendChild(this.name);
            this.name.setAttribute("aria-label", "Map name");
            document.getElementById("map_size_home").appendChild(document.getElementById("map_size_box"));
        }
        this.name.addEventListener("input", () => this.showTitle());
        this.settingsButton.onclick = () => this.openPanel(this.sheet.hidden ? this.sheet : null);
        document.getElementById("map_sheet_done").onclick = () => this.closePanels();
        this.mapsButton.onclick = () => this.openPanel(this.menu.hidden ? this.menu : null);
        document.getElementById("map_maps_new").onclick = () => this.switchTo(null, {}, document.getElementById("map_maps_new"));
        for (const [axis, id] of [["width", "map_drag_w"], ["height", "map_drag_h"]]) this.wireHandle(axis, document.getElementById(id));
    }

    showTitle() {
        document.getElementById("map_editor_title").textContent = this.name.value.trim() || this.untitled || "New map";
    }

    openPanel(panel) {
        for (const [el, button] of [[this.sheet, this.settingsButton], [this.menu, this.mapsButton]]) {
            el.hidden = el !== panel;
            button.setAttribute("aria-expanded", String(el === panel));
        }
        if (panel === this.menu) this.renderMenu();
        if (panel) panel.querySelector("input, button")?.focus({preventScroll: true});
    }

    closePanels() {
        if (!this.sheet) return;
        const back = !this.sheet.hidden ? this.settingsButton : !this.menu.hidden ? this.mapsButton : null;
        this.openPanel(null);
        back?.focus({preventScroll: true});
    }

    // Unsaved: a change since the map was opened.
    get dirty() {
        return this.done.length > 0 || this.name.value !== this.startName;
    }

    // The my-maps switcher inside the editor: each of your maps with its picture and Public or Private.
    renderMenu() {
        const rows = document.getElementById("map_maps_rows");
        rows.replaceChildren();
        if (!this.saved.some(({map}) => this.view.labs || map.players !== 4)) {
            const p = document.createElement("p");
            p.className = "ed_maps_empty";
            p.textContent = "No saved maps yet.";
            rows.appendChild(p);
        }
        for (const item of this.saved) {
            if (item.map.players === 4 && !this.view.labs) continue;
            const button = document.createElement("button");
            button.type = "button";
            button.className = "ed_maps_row";
            if (item.id === this.editing) button.setAttribute("aria-current", "true");
            const box = document.createElement("span");
            box.className = "map_thumb_box";
            box.appendChild(MapEditor.thumbnail(item.map, 36));
            const name = document.createElement("span");
            name.className = "map_list_name";
            const title = document.createElement("span");
            title.className = "map_list_title";
            title.textContent = item.map.name || "Untitled map";
            const sub = document.createElement("small");
            sub.className = "map_list_sub";
            sub.textContent = item.private ? "Private" : "Public";
            name.append(title, sub);
            button.append(box, name);
            button.onclick = () => this.switchTo(item.id, item.map, button);
            rows.appendChild(button);
        }
    }

    // Open another map (or a new one) in the editor. Unsaved changes need a second tap, so none are lost by accident.
    switchTo(id, map, button) {
        if (id !== null && id === this.editing) return this.closePanels();
        if (this.dirty && !button.classList.contains("armed")) {
            button.classList.add("armed");
            const sub = button.querySelector(".map_list_sub") || button;
            sub.dataset.was = sub.textContent;
            sub.textContent = "Tap again to drop your changes";
            setTimeout(() => {
                button.classList.remove("armed");
                if (sub.dataset.was !== undefined) sub.textContent = sub.dataset.was;
            }, 4000);
            return;
        }
        this.edit(id, map);
    }

    // Version 2: drag the board's right edge for width and its bottom edge for height, one square per square dragged.
    wireHandle(axis, handle) {
        handle.onkeydown = e => {
            const dir = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key];
            if (!dir) return;
            e.preventDefault();
            this.stepSize(axis, dir);
        };
        handle.onpointerdown = e => {
            if (e.button !== 0) return;
            e.preventDefault();
            try { handle.setPointerCapture(e.pointerId); } catch (err) { /* not an active pointer */ }
            const cell = this.board.rows[0].cells[0].getBoundingClientRect();
            const pitch = (axis === "width" ? cell.width : cell.height) * (1 + 1 / 3.4);
            const start = axis === "width" ? e.clientX : e.clientY;
            let applied = 0;
            handle.classList.add("dragging");
            handle.onpointermove = m => {
                const want = Math.round(((axis === "width" ? m.clientX : m.clientY) - start) / pitch);
                while (applied !== want) {
                    const dir = Math.sign(want - applied), before = JSON.stringify(this.draft);
                    this.stepSize(axis, dir);
                    if (JSON.stringify(this.draft) === before) break;
                    applied += dir;
                }
            };
            handle.onpointerup = handle.onpointercancel = () => {
                handle.onpointermove = handle.onpointerup = handle.onpointercancel = null;
                handle.classList.remove("dragging");
            };
        };
    }

    editedMap() {
        return QMaps.clean({...this.draft, name: this.name.value.trim()});
    }

    keep(map) {
        const same = QMaps.findIdentical(this.saved.map(item => item.map), map);
        if (same >= 0) return this.saved[same].id;
        const id = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
        this.saved.push({id, map});
        return id;
    }

    save() {
        if (QMaps.problem(this.draft)) return false;
        const map = this.editedMap();
        const item = this.saved.find(entry => entry.id === this.editing);
        if (item) {
            if (this.view.fourMap === item.map) this.view.fourMap = null;
            item.map = map;
        }
        const id = item ? item.id : this.keep(map), kept = this.saved.find(entry => entry.id === id);
        if (this.isPublic) delete kept.private;
        else kept.private = true;
        kept.at = Date.now();  // the newer edit wins between linked devices
        const onPage = !this.list.hidden;
        this.select(id);
        this.tab = "mine";  // the list next opens where the new map is
        this.returnToList = false;
        // From the Maps page, saving goes back to it with the map picked out; otherwise to New game.
        if (onPage) {
            this.chosen = kept.map;
            this.showList("mine");
            this.listFresh = true;
        } else this.closeList();
        this.editor.close();
        if (!onPage) this.slider.buttons[this.isFourSetup() ? MapEditor.MODES.findIndex(m => m.key === this.fourMode) : MapEditor.MODES.length].focus();
        const status = onPage ? this.list.querySelector(".map_status") : document.getElementById("map_import_status");
        status.textContent = "Saved: " + (map.name || "Untitled map");
        clearTimeout(this.importNotice);
        this.importNotice = setTimeout(() => { if (status.textContent.startsWith("Saved: ")) status.textContent = ""; }, 4000);
        return true;
    }

    importLink() {
        const status = document.getElementById("map_import_status");
        // A Challenge the bot link (#beat, for his video, 2026-12-04: "you click on the link and then it takes you to the
        // page where you design a map to beat the bot") opens the map editor on a blank map. Saving it comes back to
        // New game with the map picked, and the note says what to tap next. The note stays until a game starts.
        if (location.hash === "#beat") {
            history.replaceState(history.state, "", location.pathname + location.search);
            this.view.showNewGameBox();
            status.textContent = "Challenge the bot: design a map, save it, then tap Challenge the bot below.";
            clearTimeout(this.importNotice);
            this.edit();
            return;
        }
        try {
            const map = QMaps.fromHash(location.hash);
            if (!map) return;
            if (map.players === 4 && !this.view.labs) throw new Error("Enable Labs to open this four-player map.");
            // A map from a link is someone else's: it joins My maps as private (v1.0.0 code review, 2026-12-05).
            const known = QMaps.findIdentical(this.saved.map(item => item.map), map) >= 0, id = this.keep(map);
            if (!known) this.saved.find(item => item.id === id).private = true;
            this.select(id);
            status.textContent = "Map added to My maps: " + map.name;
            if (!this.view.gameOn()) this.view.showNewGameBox();
        } catch (e) {
            status.textContent = "Could not open map: " + e.message;
        }
        history.replaceState(history.state, "", location.pathname + location.search);
        clearTimeout(this.importNotice);
        this.importNotice = setTimeout(() => { status.textContent = ""; }, 6000);
    }

    async share(map, dialog) {
        const link = location.origin + location.pathname + (map.players === 4 ? "?labs=1" : "") + "#map=" + QMaps.encode(map);
        const status = dialog.querySelector(".map_status");
        status.textContent = "";
        if (navigator.share) {
            try { await navigator.share({title: map.name, url: link}); return; }
            catch (e) { if (e.name === "AbortError") return; }
        }
        try {
            await navigator.clipboard.writeText(link);
        } catch (e) {
            // Clipboard access can be unavailable on a phone using a local HTTP server.
            const input = document.createElement("input");
            input.type = "text";
            input.readOnly = true;
            input.value = link;
            input.setAttribute("aria-label", "Map link");
            status.appendChild(input);
            input.select();
            try { if (!document.execCommand("copy")) return; } catch (e) { return; }
        }
        status.textContent = "Link copied";
    }
}
