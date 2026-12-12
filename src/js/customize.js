"use strict";

// Theme (his asks, 2026-12-04/05): four presets up top, each a whole look, and Fine-tune below for dark or light mode,
// the board, the pieces, the goal rows and the fences. The colors live only in style.css (html[data-board=...] and so on). This class sets those
// attributes, saves them, and greys out any mix that would make a pawn, a goal row or the fences hard to see.
// index.html applies the saved choices before the first paint. Nothing here touches the game, the bot or the maps.
class Customize {
    constructor(view) {
        this.view = view;
        this.root = document.documentElement;
        this.box = document.getElementById("customize_box");
        this.note = document.getElementById("look_note");
        document.getElementById("look_done").onclick = () => view.closeCustomize();
        document.getElementById("look_reset").onclick = () => this.reset();
        // Presets (his ask, 2026-12-05: "have like a presets... and then give the player to tune anything specifically
        // about those presets only if it bothers them"). The parts stay under Fine-tune ("i do like the board layouts").
        // He picked this layout, mini boards with Fine-tune folded under them, from three (12/5: "A is by far the cleanest").
        // The cards slide like New game's rows (his ask, 2026-12-05: "i want the sliding function, but i liked what the
        // cards showed"): the outline moves card to card, dragging along them tries each on the whole page, and letting
        // go keeps it. The cards themselves are as before.
        const names = Customize.PRESETS.map(p => p.name);
        // Quick clicks through the cards (his bug, 2026-12-05: "there's lag if you click through these quickly"): the
        // outline moves at once, and only the last pick in a frame is applied.
        this.presetTrack = new SlideTrack(document.getElementById("look_presets"), names, i => {
            const trying = this.trying;
            this.trying = null;
            cancelAnimationFrame(this.pickFrame);
            this.pickFrame = requestAnimationFrame(() => {
                if (trying && i === trying.from) this.restore(trying.look);  // dragged back to where it was
                else this.applyPreset(Customize.PRESETS[i]);
            });
        }, i => {
            this.trying ??= {from: this.presetTrack.at, look: this.snapshot()};
            if (i === this.trying.from) this.restore(this.trying.look, false);
            else this.tryPreset(Customize.PRESETS[i]);
        });
        this.presetTrack.el.classList.add("look_track");
        this.presetTrack.buttons.forEach((b, i) => b.classList.add("look_preset", Customize.PRESETS[i].look.theme));
        this.fineOpen = false;
        this.fineToggle = document.getElementById("look_fine_toggle");
        this.fineToggle.onclick = () => {
            this.fineOpen = !this.fineOpen;
            this.render();
        };
    }

    // The preset this look is, or the nearest one and how many parts differ from it.
    match() {
        const now = this.current();
        let preset = null, edits = Infinity;
        for (const p of Customize.PRESETS) {
            const d = Customize.LOOK_KEYS.filter(k => k === "theme" ? Customize.mode(p.look.theme) !== Customize.mode(now.theme)
                : p.look[k] !== now[k]).length;
            if (d < edits) [preset, edits] = [p, d];
        }
        return {preset, edits};
    }

    label() {
        const {preset, edits} = this.match();
        return edits === 0 ? preset.name : edits <= 2 ? preset.name + ", edited" : "Custom";
    }

    // A preset brings its own background (Walnut black, Night and Card table dark blue: his ask, 2026-12-05). Fine-tune can change it,
    // and the preset still counts as picked, since match() only checks light or dark.
    applyPreset(p) {
        for (const k of Customize.LOOK_KEYS) if (k !== "theme") this.root.dataset[k] = p.look[k];
        this.save();
        this.set("theme", p.look.theme);
    }

    static mode(theme) { return theme === "light" ? "light" : "dark"; }

    // A small picture of a preset: goal rows, squares, both pawns and one of your fences, in its own colors.
    static miniBoard(c) {
        const step = 20, rects = [];
        for (let r = 0; r < 5; r++) {
            for (let col = 0; col < 5; col++) {
                const fill = r === 0 ? c["goal-light"] : r === 4 ? c["goal-dark"] : c.cell;
                rects.push(`<rect x="${4 + col * step}" y="${4 + r * step}" width="16" height="16" rx="1.5" fill="${fill}"/>`);
            }
        }
        const ring = c.outlined === "1" ? ` stroke="${c["pawn-ring"]}" stroke-width="1.4"` : "";
        return `<svg class="look_mini" viewBox="0 0 104 104" aria-hidden="true"><rect width="104" height="104" rx="6" fill="${c.groove}"/>`
            + rects.join("") + `<rect x="24" y="40.5" width="36" height="3" rx="1" fill="${c.wall}"/>`
            + `<circle cx="52" cy="32" r="6" fill="${c["pawn-dark"]}"/><circle cx="32" cy="72" r="6" fill="${c["pawn-light"]}"${ring}/></svg>`;
    }

    // The look as it is now, to put back after a drag that ends where it started.
    snapshot() {
        const look = {};
        for (const k of Customize.LOOK_KEYS) look[k] = this.root.dataset[k];
        return look;
    }

    restore(look, keep = true) {
        for (const k of Customize.LOOK_KEYS) {
            if (k === "theme") continue;
            if (look[k]) this.root.dataset[k] = look[k];
            else delete this.root.dataset[k];
        }
        if (keep) {
            this.save();
            this.set("theme", look.theme || "dark");
        } else this.root.dataset.theme = look.theme || "dark";
    }

    // Shows a preset on the page without saving it.
    tryPreset(p) {
        for (const k of Customize.LOOK_KEYS) this.root.dataset[k] = p.look[k];
    }

    renderPresets() {
        const {preset, edits} = this.match();
        this.box.classList.toggle("fine_open", this.fineOpen);
        this.fineToggle.textContent = (this.fineOpen ? "Hide fine-tune" : "Fine-tune") + (edits ? " · " + this.label() : "");
        this.fineToggle.setAttribute("aria-expanded", this.fineOpen);
        Customize.PRESETS.forEach((p, i) => {
            const b = this.presetTrack.buttons[i];
            if (!b.querySelector(".look_mini")) b.innerHTML = Customize.miniBoard(this.probe(p.look)) + `<span class="look_preset_name"></span>`;
            b.querySelector(".look_preset_name").textContent = p.name + (p === preset && edits && edits <= 2 ? ", edited" : "");
        });
        // The outline shows only on an unedited preset, as before.
        const at = Customize.PRESETS.indexOf(preset);
        this.presetTrack.el.classList.toggle("no_pick", at < 0 || edits > 0);
        if (!this.presetTrack.drag) this.presetTrack.set(Math.max(0, at));
    }

    render() {
        if (this.fineOpen) this.renderParts();  // folded away, they wait until Fine-tune opens
        this.renderPresets();
    }


    // What each choice is now: a saved preset, or the one the theme implies.
    current() {
        const theme = Customize.BACKGROUNDS[this.root.dataset.theme] ? this.root.dataset.theme : "dark", state = {theme};
        const mode = theme === "light" ? "light" : "dark";
        for (const {key} of Customize.FIELDS) if (key !== "theme") state[key] = this.root.dataset[key] || Customize.IMPLIED[mode][key];
        return state;
    }

    // The colors a state would give, read from the stylesheet. Reading them off the page itself made the browser restyle
    // the whole page each time, about 30 times per click (2 s on his laptop, 2026-12-05), so they are read in a hidden
    // page holding only the stylesheet, and each answer is kept. Until that page loads, the real page answers.
    probe(state) {
        const keys = ["theme", ...Customize.FIELDS.map(f => f.key).filter(k => k !== "theme")];
        const id = keys.map(k => state[k] ?? "").join("|");
        this.probed ??= new Map();
        if (this.probed.has(id)) return this.probed.get(id);
        const root = this.probeRoot(), own = root === this.root, old = {};
        if (own) for (const k of keys) old[k] = root.dataset[k];
        for (const k of keys) {
            if (state[k] === undefined) delete root.dataset[k];
            else root.dataset[k] = state[k];
        }
        // The four-seat colors live on the board's own element (.app), so they are read there.
        const labs = this.root.dataset.labs === "1", appEl = (own ? document : root).querySelector(".app") ?? root;
        if (!own) {
            if (labs) root.dataset.labs = "1";
            else delete root.dataset.labs;
        }
        const css = getComputedStyle(appEl), colors = {};
        for (const name of ["bg", "groove", "cell", "goal-light", "goal-dark", "pawn-light", "pawn-dark", "pawn-ring", "wall", "map-wall", "outlined", "accent", "accent-text"]) {
            colors[name] = css.getPropertyValue("--" + name).trim();
        }
        // Labs: Green and Blue, and their goal tints, are checked as well (his ask, 2026-12-11: four seats consistent in theme).
        // If this browser can't turn one of them into a plain color, the seats are left out, and the 2-player check stands alone.
        if (labs) {
            const seats = ["pawn-green", "pawn-blue", "four-goal-1", "four-goal-3"].map(name => [name, this.hex(appEl, "var(--" + name + ")")]);
            if (seats.every(([, v]) => v)) Object.assign(colors, Object.fromEntries(seats));
        }
        if (own) {
            for (const k of keys) {
                if (old[k] === undefined) delete root.dataset[k];
                else root.dataset[k] = old[k];
            }
        } else this.probed.set(id, colors);
        return colors;
    }

    // A CSS color (a color-mix too) as #rrggbb, resolved on the given element, or null when the canvas can't read it
    // (it would otherwise come back black and cross out every piece set).
    hex(el, value) {
        const swatch = el.ownerDocument.createElement("i");
        swatch.style.cssText = "display:none;background:" + value;
        el.appendChild(swatch);
        const resolved = getComputedStyle(swatch).backgroundColor;
        swatch.remove();
        this.canvas ??= document.createElement("canvas").getContext("2d", {willReadFrequently: true});
        this.canvas.fillStyle = "#010203";
        this.canvas.fillStyle = resolved;
        if (this.canvas.fillStyle === "#010203") return null;
        this.canvas.fillRect(0, 0, 1, 1);
        const [r, g, b] = this.canvas.getImageData(0, 0, 1, 1).data;
        return "#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join("");
    }

    probeRoot() {
        if (this.probePage) return this.probePage;
        if (!this.probeFrame && document.body) {
            const frame = this.probeFrame = document.createElement("iframe"), sheet = document.querySelector('link[rel="stylesheet"][href*="style.css"]');
            frame.setAttribute("aria-hidden", "true");
            frame.tabIndex = -1;
            frame.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden;pointer-events:none";
            document.body.appendChild(frame);
            const doc = frame.contentDocument;
            doc.open();
            doc.write('<!doctype html><html><head><link rel="stylesheet"></head><body><div class="app"></div></body></html>');
            doc.close();
            const link = doc.querySelector("link");
            link.onload = () => {
                this.probePage = doc.documentElement;
                this.probed = new Map();
                this.render();
            };
            link.href = sheet ? sheet.href : "style.css";
        }
        return this.root;
    }

    static rgb(hex) {
        const n = parseInt(hex.replace("#", ""), 16);
        return [n >> 16 & 255, n >> 8 & 255, n & 255];
    }

    static luminance(hex) {
        const [r, g, b] = Customize.rgb(hex).map(v => {
            v /= 255;
            return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    static contrast(a, b) {
        const [x, y] = [Customize.luminance(a), Customize.luminance(b)].sort((p, q) => q - p);
        return (x + 0.05) / (y + 0.05);
    }

    static distance(a, b) {
        const p = Customize.rgb(a), q = Customize.rgb(b);
        return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    }

    // Both pawns stand out from every square they can stand on (an outlined light pawn needs only its ring to), the
    // two pawns differ, both goal rows differ from the plain squares, and your fences stand out from the grooves,
    // the squares and the map's own fences.
    static readable(c) {
        const squares = [c.cell, c["goal-light"], c["goal-dark"]];
        const lightOk = c.outlined === "1" ? squares.every(sq => Customize.contrast(c["pawn-ring"], sq) >= 3)
            : squares.every(sq => Customize.contrast(c["pawn-light"], sq) >= 1.2);
        const darkOk = squares.every(sq => Customize.contrast(c["pawn-dark"], sq) >= 2);
        const pawnsDiffer = Customize.contrast(c["pawn-light"], c["pawn-dark"]) >= 3;
        const goalsOk = Customize.distance(c["goal-light"], c.cell) >= 40 && Customize.distance(c["goal-dark"], c.cell) >= 40;  // was 15 (12/5)
        const fencesOk = Customize.distance(c.wall, c.groove) >= 60 && Customize.distance(c.wall, c.cell) >= 60
            && Customize.distance(c.wall, c["map-wall"]) >= 60;
        return lightOk && darkOk && pawnsDiffer && goalsOk && fencesOk && Customize.seatsReadable(c);
    }

    // Labs, four players (his ask, 2026-12-11): Green and Blue get the same care as White and Black. Each stands out from the
    // squares and from the other seat's goal tint, the four pawns are easy to tell apart, and the four goal tints are
    // told apart. A seat is seen by its lightness (contrast 1.3) or by a clear change of color (RGB distance 80).
    // Without the Labs colors (c has no Green) there is nothing more to check, so the 2-player look is judged as before.
    static seatsReadable(c) {
        if (!c["pawn-green"]) return true;
        const seen = (p, q) => Customize.contrast(p, q) >= 1.3 || Customize.distance(p, q) >= 80;
        const apart = (p, q) => Customize.contrast(p, q) >= 2 || Customize.distance(p, q) >= 120;
        const green = c["pawn-green"], blue = c["pawn-blue"], tints = [c["goal-light"], c["four-goal-1"], c["goal-dark"], c["four-goal-3"]];
        const squares = [c.cell, c["goal-light"], c["goal-dark"]];
        const pawnsOk = [green, blue].every(p => squares.every(q => seen(p, q)))
            && seen(green, c["four-goal-3"]) && seen(blue, c["four-goal-1"]);
        const pawnsApart = apart(green, blue) && [green, blue].every(p => apart(p, c["pawn-light"]) && apart(p, c["pawn-dark"]));
        // White's and Black's pawns also cross Green's and Blue's goal tints.
        const oldOk = [c["four-goal-1"], c["four-goal-3"]].every(t => (c.outlined === "1" ? Customize.contrast(c["pawn-ring"], t) >= 3
            : Customize.contrast(c["pawn-light"], t) >= 1.2) && Customize.contrast(c["pawn-dark"], t) >= 2);
        const tintsOk = [c["four-goal-1"], c["four-goal-3"]].every(t => Customize.distance(t, c.cell) >= 40)
            && tints.every((a, i) => tints.every((b, j) => j <= i || (i === 0 && j === 2) || Customize.distance(a, b) >= 40));
        return pawnsOk && pawnsApart && oldOk && tintsOk;
    }

    // An accent reads as a button (its text on it) and as a link or ring on the page.
    static accentOk(c) {
        return Customize.contrast(c.accent, c["accent-text"]) >= 4.5 && Customize.contrast(c.accent, c.bg) >= 3;
    }

    renderParts() {
        const now = this.current();
        let blocked = false;
        for (const field of Customize.FIELDS) {
            const box = document.getElementById("look_" + field.key);
            // Raised / Outlined is a sliding pill like the others (his ask, 2026-12-05: "make it consistent with the others").
            if (!field.swatch) {
                const values = field.options.map(([value]) => value);
                this.tracks ??= {};
                if (!this.tracks[field.key]) {
                    box.classList.remove("segmented");
                    this.tracks[field.key] = new SlideTrack(box, field.options.map(([, name]) => name), i => this.set(field.key, values[i]));
                }
                const off = values.map((value, i) => [i, value]).filter(([, value]) => value !== now[field.key]
                    && !Customize.readable(this.probe({...now, [field.key]: value}))).map(([i]) => i);
                if (off.length) blocked = true;
                this.tracks[field.key].set(values.indexOf(now[field.key]), off);
                continue;
            }
            this.wireDrag(box, field.key);
            box.replaceChildren();
            for (const [value, name] of field.options) {
                const colors = this.probe({...now, [field.key]: value});
                const ok = field.key === "accent" ? Customize.accentOk(colors) : Customize.readable(colors), selected = now[field.key] === value;
                const b = document.createElement("button");
                b.type = "button";
                b.classList.toggle("selected", selected);
                b.setAttribute("aria-pressed", selected);
                if (field.swatch) {
                    b.className += " look_swatch look_" + field.key;
                    b.innerHTML = Customize.paint(field.key, colors);
                    b.setAttribute("aria-label", name);
                    b.title = ok ? name : name + ": too close to another color here";
                } else {
                    b.textContent = name;
                }
                if (!ok && !selected) {
                    b.disabled = true;
                    blocked = true;
                }
                b.dataset.value = value;
                b.onclick = e => { if (e.detail === 0) this.set(field.key, value); };  // Enter or Space; pointers go through wireDrag
                box.appendChild(b);
            }
            const label = document.querySelector(`[data-look-name="${field.key}"]`);
            if (label) label.textContent = field.options.find(([value]) => value === now[field.key])?.[1] ?? "";
        }
        this.note.hidden = !blocked;
    }

    // Press on a swatch row and drag: the ring follows the pointer from swatch to swatch, picking as it goes, and skips
    // the crossed-out ones (his ask, 2026-12-05: "the only thing that needs changing is the drag feature to make it
    // consistent with the others"). The row is rebuilt after each pick, so the swatch is found from the pointer's spot.
    wireDrag(box, key) {
        if (box.dataset.drag) return;
        box.dataset.drag = "1";
        let held = null;
        const pickAt = e => {
            const r = box.getBoundingClientRect(), y = Math.max(r.top + 1, Math.min(r.bottom - 1, e.clientY));
            let best = null, far = Infinity;
            for (const b of box.querySelectorAll("button:not(:disabled)")) {
                const q = b.getBoundingClientRect();
                const dx = Math.max(q.left - e.clientX, 0, e.clientX - q.right), dy = Math.max(q.top - y, 0, y - q.bottom);
                const d = dx * dx + 4 * dy * dy;
                if (d < far) { far = d; best = b; }
            }
            if (best && !best.classList.contains("selected")) this.set(key, best.dataset.value);
        };
        box.addEventListener("pointerdown", e => {
            if (e.button !== 0) return;
            held = e.pointerId;
            try { box.setPointerCapture(e.pointerId); } catch (err) { /* a pointer that is already gone */ }
            pickAt(e);
        });
        box.addEventListener("pointermove", e => { if (held === e.pointerId) pickAt(e); });
        const end = () => { held = null; };
        box.addEventListener("pointerup", end);
        box.addEventListener("pointercancel", end);
    }

    static paint(key, c) {
        if (key === "board") return `<i style="background:${c.cell};box-shadow:0 0 0 3px ${c.groove}"></i>`;
        if (key === "pieces") {
            const ring = c.outlined === "1" ? `;box-shadow:inset 0 0 0 1.5px ${c["pawn-ring"]}` : "";
            // Labs: the set's four seats, in turn order (White, Green, Black, Blue), smaller to fit the same swatch.
            const seats = c["pawn-green"] ? `<i style="background:${c["pawn-green"]}"></i>` : "";
            const blue = c["pawn-green"] ? `<i style="background:${c["pawn-blue"]}"></i>` : "";
            return `<i style="background:${c["pawn-light"]}${ring}"></i>${seats}<i style="background:${c["pawn-dark"]};box-shadow:0 0 0 1px ${c.cell}"></i>${blue}`;
        }
        if (key === "theme") return `<i style="background:${c.bg}"></i>`;
        if (key === "goals") return `<i style="background:${c["goal-light"]}"></i><i style="background:${c["goal-dark"]}"></i>`;
        if (key === "accent") return `<i style="background:${c.accent}"></i>`;
        return `<i style="background:${c.wall};box-shadow:0 0 0 4px ${c.groove}"></i>`;
    }

    set(key, value) {
        if (key === "theme") {
            this.root.dataset.theme = value;
            document.querySelector('meta[name="theme-color"]').content = Customize.BACKGROUNDS[value];
            try { localStorage.setItem("quoridorTheme", value); } catch (e) { /* storage blocked */ }
            // An accent that can't be read on the new background goes back to the theme's own.
            if (this.root.dataset.accent && !Customize.accentOk(this.probe(this.current()))) {
                delete this.root.dataset.accent;
                this.save();
            }
        } else {
            this.root.dataset[key] = value;
            this.save();
        }
        this.render();
    }

    save() {
        const look = {};
        for (const {key} of Customize.FIELDS) if (key !== "theme" && this.root.dataset[key]) look[key] = this.root.dataset[key];
        try {
            if (Object.keys(look).length) localStorage.setItem("quoridorLook", JSON.stringify(look));
            else localStorage.removeItem("quoridorLook");
        } catch (e) { /* storage blocked */ }
    }

    // Back to the current mode's own look. The mode itself stays as chosen.
    // Reset to default is Walnut, the new-player look (his pick, 2026-12-05).
    reset() {
        this.applyPreset(Customize.PRESETS.find(p => p.key === "walnut"));
    }
}

// The theme's own look, as presets (a choice nobody saved shows as one of these).
Customize.IMPLIED = {
    dark: {board: "maple", pieces: "ivory", pieceStyle: "raised", goals: "honey", fences: "amber", accent: "amber"},
    light: {board: "paper", pieces: "ink", pieceStyle: "outlined", goals: "cream", fences: "terracotta", accent: "ink"},
};
// Presets: whole looks made of the parts below, each passing readable() (his ask, 2026-12-05). Maple and Paper are
// the old Dark and Light defaults. He kept four of the first five (12/5: "Gallery i think we can drop") and asked for
// Walnut in its place.
Customize.LOOK_KEYS = ["theme", "pieceStyle", "board", "pieces", "goals", "fences", "accent"];
Customize.PRESETS = [
    // Walnut first: the look a new player starts on (his order and pick, 2026-12-05: "Walnut, Maple, Card table, Night,
    // Paper", "I'd like Walnut to be default for a new player"). Maple's look on the darker wood.
    {key: "walnut", name: "Walnut", note: "Walnut squares, amber fences",
        look: {theme: "black", pieceStyle: "raised", board: "walnut", pieces: "ivory", goals: "honey", fences: "amber", accent: "honey"}},
    {key: "maple", name: "Maple", note: "Maple squares, amber fences",
        look: {theme: "dark", pieceStyle: "raised", board: "maple", pieces: "ivory", goals: "honey", fences: "amber", accent: "amber"}},
    {key: "cardtable", name: "Card table", note: "Green felt, ruby pieces",
        look: {theme: "navy", pieceStyle: "raised", board: "felt", pieces: "ruby", goals: "moss", fences: "amber", accent: "cream"}},
    {key: "night", name: "Night", note: "Slate and navy, crimson fences",
        look: {theme: "navy", pieceStyle: "raised", board: "slate", pieces: "navy", goals: "sky", fences: "crimson", accent: "sky"}},
    // The one light page goes last, its tile in light colors (his ask, 2026-12-05: "make it obvious that one is light mode").
    {key: "paper", name: "Paper", note: "Ink on warm paper",
        look: {theme: "light", pieceStyle: "outlined", board: "paper", pieces: "ink", goals: "cream", fences: "terracotta", accent: "ink"}},
];
// The page's background, which also picks dark or light text (his ask, 2026-12-05: "can you make an option to customize
// the background? Like maybe the light one, dark blue, black"). "dark" is the charcoal the app always had. The colors
// live in style.css; these are the phone's status bar colors (meta theme-color) to match.
Customize.BACKGROUNDS = {dark: "#151617", navy: "#0f1724", black: "#000000", light: "#f7f5f0"};
Customize.FIELDS = [
    {key: "theme", swatch: true, options: [["dark", "Charcoal"], ["navy", "Dark blue"], ["black", "Black"], ["light", "Light"]]},
    {key: "pieceStyle", options: [["raised", "Raised"], ["outlined", "Outlined"]]},
    {key: "board", swatch: true, options: [["maple", "Maple"], ["walnut", "Walnut"], ["paper", "Paper"], ["slate", "Slate"], ["felt", "Felt"], ["stone", "Stone"]]},
    {key: "pieces", swatch: true, options: [["ivory", "Ivory and ebony"], ["ink", "White and ink"], ["ruby", "Cream and ruby"], ["navy", "Mist and navy"], ["jade", "Mist and jade"]]},
    {key: "goals", swatch: true, options: [["honey", "Honey"], ["cream", "Cream"], ["rose", "Rose"], ["sky", "Sky"], ["mint", "Mint"], ["moss", "Moss"]]},
    {key: "fences", swatch: true, options: [["amber", "Amber"], ["terracotta", "Terracotta"], ["ink", "Ink"], ["cobalt", "Cobalt"], ["crimson", "Crimson"], ["ivory", "Ivory"]]},
    {key: "accent", swatch: true, options: [["honey", "Honey"], ["amber", "Amber"], ["cream", "Cream"], ["sage", "Sage"], ["sky", "Sky"], ["ink", "Ink"]]},
];
