"use strict";

class MapEditor {
    constructor(view) {
        this.view = view;
        this.saved = [];
        this.choice = null;
        this.side = 1;
        try {
            const stored = JSON.parse(localStorage.getItem("quoridorMaps") || "{}");
            if (Array.isArray(stored.saved)) this.saved = stored.saved;
            this.choice = stored.choice || null;
            this.side = stored.side === 2 ? 2 : 1;
        } catch (e) { /* storage blocked */ }

        this.list = document.getElementById("map_list");
        this.editor = document.getElementById("map_editor");
        this.pick = document.getElementById("map_pick");
        this.sidePicker = document.getElementById("map_side");
        this.name = document.getElementById("map_name");
        this.check = document.getElementById("map_check");
        this.tools = Array.from(document.querySelectorAll("#map_tools button"));
        this.saveButton = document.getElementById("map_save");
        this.playButton = document.getElementById("map_play");
        this.shareButton = document.getElementById("map_share");

        // The editor uses the same squares and wall slots as the game board.
        this.board = view.htmlBoardTable.cloneNode(true);
        this.board.id = "map_editor_board";
        this.board.classList.add("human_light");
        this.board.setAttribute("aria-label", "Map board");
        for (const pawn of this.board.querySelectorAll(".pawn")) pawn.remove();
        document.getElementById("map_board_slot").replaceWith(this.board);
        this.board.onclick = e => this.editBoard(e);

        this.pick.onclick = () => this.showList();
        for (const button of this.sidePicker.querySelectorAll("button")) {
            button.onclick = () => this.select(this.choice, Number(button.dataset.side));
        }
        document.getElementById("map_new").onclick = () => this.edit();
        document.getElementById("map_list_close").onclick = () => this.list.close();
        for (const button of this.tools) button.onclick = () => this.selectTool(button.dataset.tool);
        this.saveButton.onclick = () => this.save();
        this.playButton.onclick = () => {
            if (this.save()) view.startNewGame(view.humanFirst ?? true, view.numOfMCTSSimulations);
        };
        this.shareButton.onclick = () => this.share(this.editedMap(), this.editor);
        document.getElementById("map_cancel").onclick = () => this.editor.close();
        this.editor.addEventListener("close", () => {
            if (this.returnToList) this.showList();
        });

        this.steppers = {
            bottom: document.getElementById("map_fences_bottom"),
            top: document.getElementById("map_fences_top")
        };
        for (const [side, box] of Object.entries(this.steppers)) {
            const [down, up] = box.querySelectorAll("button");
            down.onclick = () => this.stepFences(side, -1);
            up.onclick = () => this.stepFences(side, 1);
        }
    }

    get map() {
        const sample = QMaps.SAMPLES.find((m, i) => this.choice === "sample-" + i);
        return sample || this.saved.find(item => item.id === this.choice)?.map || null;
    }

    load() {
        this.select(this.choice, this.side);
        this.importLink();
        window.addEventListener("hashchange", () => this.importLink());
    }

    persist() {
        try {
            localStorage.setItem("quoridorMaps", JSON.stringify({saved: this.saved, choice: this.choice, side: this.side}));
        } catch (e) { /* storage blocked */ }
    }

    select(id, side = 1) {
        this.choice = id;
        const map = this.map;
        if (!map) this.choice = null;
        this.side = map ? side : 1;
        this.pick.textContent = map ? map.name : "Standard";
        this.sidePicker.hidden = !map;
        for (const button of this.sidePicker.querySelectorAll("button")) {
            const selected = Number(button.dataset.side) === this.side;
            button.classList.toggle("selected", selected);
            button.setAttribute("aria-pressed", selected);
        }
        if (map) {
            const {walls} = this.side === 2 ? QMaps.rotate(map) : map;
            this.view.fences = {human: walls.bottom, bot: walls.top};
        } else {
            this.view.fences = this.view.standardFences;
        }
        this.view.renderFencePicker();
        this.persist();
    }

    showList() {
        const rows = document.getElementById("map_rows");
        rows.replaceChildren();
        this.list.querySelector(".map_status").textContent = "";
        const starters = QMaps.SAMPLES.map((map, i) => ({id: "sample-" + i, map}));
        for (const {id, map} of [{id: null, map: {name: "Standard"}}, ...starters, ...this.saved]) {
            const row = document.createElement("div"), name = document.createElement("div");
            row.className = "map_list_row";
            name.className = "map_list_name";
            name.textContent = map.name;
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
            };
            add("Play", () => {
                this.select(id);
                this.list.close();
            });
            if (this.saved.some(item => item.id === id)) {
                add("Edit", () => this.edit(id, map));
                add("Share", () => this.share(map, this.list));
                add("Delete", () => {
                    if (!confirm("Delete “" + map.name + "”?")) return;
                    this.saved = this.saved.filter(item => item.id !== id);
                    if (this.choice === id) this.select(null);
                    else this.persist();
                    this.showList();
                });
            }
            row.appendChild(actions);
            rows.appendChild(row);
        }
        if (!this.list.open) this.list.showModal();
    }

    edit(id = null, map = {}) {
        this.editing = id;
        this.draft = QMaps.clean(map);
        this.name.value = map.name || "";
        this.editor.querySelector(".map_status").textContent = "";
        this.selectTool("fence");
        this.renderDraft();
        this.returnToList = true;
        this.list.close();
        this.editor.showModal();
    }

    selectTool(tool) {
        this.board.dataset.tool = tool;
        for (const button of this.tools) {
            const selected = button.dataset.tool === tool;
            button.classList.toggle("selected", selected);
            button.setAttribute("aria-pressed", selected);
        }
    }

    editBoard(e) {
        const cell = e.target.closest("td");
        if (!cell) return;
        const row = cell.parentElement.rowIndex, col = cell.cellIndex, tool = this.board.dataset.tool;
        if (tool === "bottom" || tool === "top") {
            if (row % 2 || col % 2) return;
            this.draft[tool] = [row / 2, col / 2];
        } else {
            if (row % 2 === col % 2 || row === 16 || col === 16) return;
            const t = row % 2 ? "h" : "v", r = row >> 1, c = col >> 1;
            const i = this.draft.fences.findIndex(f => f[0] === t && f[1] === r && f[2] === c);
            if (i >= 0) this.draft.fences.splice(i, 1);
            else if (tool === "fence") this.draft.fences.push([t, r, c]);
        }
        this.renderDraft();
    }

    stepFences(side, dir) {
        this.draft.walls[side] = View.nextFenceCount(this.draft.walls[side], dir);
        View.renderFenceStepper(this.steppers[side], this.draft.walls[side]);
    }

    renderDraft() {
        for (const el of this.board.querySelectorAll(".map_fence, .pawn")) el.remove();
        for (const [t, r, c] of this.draft.fences) View.addWall(this.board, t, r, c, true);
        for (const [i, side] of ["bottom", "top"].entries()) {
            const [r, c] = this.draft[side], pawn = document.createElement("div");
            pawn.className = "pawn pawn" + i;
            pawn.setAttribute("role", "img");
            pawn.setAttribute("aria-label", i === 0 ? "Your start" : "Bot start");
            this.board.rows[r * 2].cells[c * 2].appendChild(pawn);
            View.renderFenceStepper(this.steppers[side], this.draft.walls[side]);
        }
        const reason = QMaps.problem(this.draft);
        this.check.textContent = reason ? reason[0].toUpperCase() + reason.slice(1) : "Ready to play";
        this.check.classList.toggle("warning", !!reason);
        for (const button of [this.saveButton, this.playButton, this.shareButton]) button.disabled = !!reason;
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
        if (item) item.map = map;
        this.select(item ? item.id : this.keep(map));
        this.returnToList = false;
        this.editor.close();
        this.pick.focus();
        return true;
    }

    importLink() {
        const status = document.getElementById("map_import_status");
        try {
            const map = QMaps.fromHash(location.hash);
            if (!map) return;
            this.select(this.keep(map));
            status.textContent = "Map added: " + map.name;
            this.view.showNewGameBox();
        } catch (e) {
            status.textContent = "This map link is invalid.";
        }
        history.replaceState(history.state, "", location.pathname + location.search);
        clearTimeout(this.importNotice);
        this.importNotice = setTimeout(() => { status.textContent = ""; }, 6000);
    }

    async share(map, dialog) {
        const link = location.origin + location.pathname + "#map=" + QMaps.encode(map);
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
