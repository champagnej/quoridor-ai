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

    // A dark preset keeps a dark blue or black background you picked: the background is the page, the preset the board.
    applyPreset(p) {
        for (const k of Customize.LOOK_KEYS) if (k !== "theme") this.root.dataset[k] = p.look[k];
        this.save();
        const now = this.current().theme;
        this.set("theme", Customize.mode(p.look.theme) === Customize.mode(now) ? now : p.look.theme);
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

    renderPresets() {
        const box = document.getElementById("look_presets"), {preset, edits} = this.match();
        box.replaceChildren();
        this.box.classList.toggle("fine_open", this.fineOpen);
        this.fineToggle.textContent = (this.fineOpen ? "Hide fine-tune" : "Fine-tune") + (edits ? " · " + this.label() : "");
        this.fineToggle.setAttribute("aria-expanded", this.fineOpen);
        for (const p of Customize.PRESETS) {
            const b = document.createElement("button"), selected = p === preset && edits === 0;
            b.type = "button";
            b.className = "look_preset" + (p.look.theme === "light" ? " light" : "");
            b.classList.toggle("selected", selected);
            b.setAttribute("aria-pressed", selected);
            b.innerHTML = Customize.miniBoard(this.probe(p.look)) + `<span class="look_preset_name"></span>`;
            b.querySelector(".look_preset_name").textContent = p.name + (p === preset && edits && edits <= 2 ? ", edited" : "");
            b.onclick = () => this.applyPreset(p);
            box.appendChild(b);
        }
    }

    render() {
        this.renderParts();
        this.renderPresets();
    }


    // What each choice is now: a saved preset, or the one the theme implies.
    current() {
        const theme = Customize.BACKGROUNDS[this.root.dataset.theme] ? this.root.dataset.theme : "dark", state = {theme};
        const mode = theme === "light" ? "light" : "dark";
        for (const {key} of Customize.FIELDS) if (key !== "theme") state[key] = this.root.dataset[key] || Customize.IMPLIED[mode][key];
        return state;
    }

    // The colors a state would give, read from the stylesheet. Attributes are swapped and put back in one go, so
    // nothing paints in between.
    probe(state) {
        const keys = ["theme", ...Customize.FIELDS.map(f => f.key).filter(k => k !== "theme")];
        const old = {};
        for (const k of keys) old[k] = this.root.dataset[k];
        for (const k of keys) this.root.dataset[k] = state[k];
        const css = getComputedStyle(this.root), colors = {};
        for (const name of ["bg", "groove", "cell", "goal-light", "goal-dark", "pawn-light", "pawn-dark", "pawn-ring", "wall", "map-wall", "outlined"]) {
            colors[name] = css.getPropertyValue("--" + name).trim();
        }
        for (const k of keys) {
            if (old[k] === undefined) delete this.root.dataset[k];
            else this.root.dataset[k] = old[k];
        }
        return colors;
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
        const goalsOk = Customize.distance(c["goal-light"], c.cell) >= 15 && Customize.distance(c["goal-dark"], c.cell) >= 15;
        const fencesOk = Customize.distance(c.wall, c.groove) >= 60 && Customize.distance(c.wall, c.cell) >= 60
            && Customize.distance(c.wall, c["map-wall"]) >= 60;
        return lightOk && darkOk && pawnsDiffer && goalsOk && fencesOk;
    }

    renderParts() {
        const now = this.current();
        let blocked = false;
        for (const field of Customize.FIELDS) {
            const box = document.getElementById("look_" + field.key);
            box.replaceChildren();
            for (const [value, name] of field.options) {
                const colors = this.probe({...now, [field.key]: value});
                const ok = Customize.readable(colors), selected = now[field.key] === value;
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
                b.onclick = () => this.set(field.key, value);
                box.appendChild(b);
            }
            const label = document.querySelector(`[data-look-name="${field.key}"]`);
            if (label) label.textContent = field.options.find(([value]) => value === now[field.key])?.[1] ?? "";
        }
        this.note.hidden = !blocked;
    }

    static paint(key, c) {
        if (key === "board") return `<i style="background:${c.cell};box-shadow:0 0 0 3px ${c.groove}"></i>`;
        if (key === "pieces") {
            const ring = c.outlined === "1" ? `;box-shadow:inset 0 0 0 1.5px ${c["pawn-ring"]}` : "";
            return `<i style="background:${c["pawn-light"]}${ring}"></i><i style="background:${c["pawn-dark"]};box-shadow:0 0 0 1px ${c.cell}"></i>`;
        }
        if (key === "theme") return `<i style="background:${c.bg}"></i>`;
        if (key === "goals") return `<i style="background:${c["goal-light"]}"></i><i style="background:${c["goal-dark"]}"></i>`;
        return `<i style="background:${c.wall};box-shadow:0 0 0 4px ${c.groove}"></i>`;
    }

    set(key, value) {
        if (key === "theme") {
            this.root.dataset.theme = value;
            document.querySelector('meta[name="theme-color"]').content = Customize.BACKGROUNDS[value];
            try { localStorage.setItem("quoridorTheme", value); } catch (e) { /* storage blocked */ }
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
    reset() {
        for (const {key} of Customize.FIELDS) if (key !== "theme") delete this.root.dataset[key];
        this.save();
        this.render();
    }
}

// The theme's own look, as presets (a choice nobody saved shows as one of these).
Customize.IMPLIED = {
    dark: {board: "maple", pieces: "ivory", pieceStyle: "raised", goals: "honey", fences: "amber"},
    light: {board: "paper", pieces: "ink", pieceStyle: "outlined", goals: "cream", fences: "terracotta"},
};
// Presets: whole looks made of the parts below, each passing readable() (his ask, 2026-12-05). Maple and Paper are
// the old Dark and Light defaults. He kept four of the first five (12/5: "Gallery i think we can drop") and asked for
// Walnut in its place.
Customize.LOOK_KEYS = ["theme", "pieceStyle", "board", "pieces", "goals", "fences"];
Customize.PRESETS = [
    {key: "maple", name: "Maple", note: "Maple squares, amber fences",
        look: {theme: "dark", pieceStyle: "raised", board: "maple", pieces: "ivory", goals: "honey", fences: "amber"}},
    // Maple's look on the darker wood (his ask, 2026-12-05: "a player may reasonably prefer maple vs walnut").
    {key: "walnut", name: "Walnut", note: "Walnut squares, amber fences",
        look: {theme: "dark", pieceStyle: "raised", board: "walnut", pieces: "ivory", goals: "honey", fences: "amber"}},
    {key: "night", name: "Night", note: "Slate and navy, crimson fences",
        look: {theme: "dark", pieceStyle: "raised", board: "slate", pieces: "navy", goals: "sky", fences: "crimson"}},
    {key: "cardtable", name: "Card table", note: "Green felt, ruby pieces",
        look: {theme: "dark", pieceStyle: "raised", board: "felt", pieces: "ruby", goals: "honey", fences: "amber"}},
    // The one light page goes last, its tile in light colors (his ask, 2026-12-05: "make it obvious that one is light mode").
    {key: "paper", name: "Paper", note: "Ink on warm paper",
        look: {theme: "light", pieceStyle: "outlined", board: "paper", pieces: "ink", goals: "cream", fences: "terracotta"}},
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
    {key: "goals", swatch: true, options: [["honey", "Honey"], ["cream", "Cream"], ["rose", "Rose"], ["sky", "Sky"], ["mint", "Mint"]]},
    {key: "fences", swatch: true, options: [["amber", "Amber"], ["terracotta", "Terracotta"], ["ink", "Ink"], ["cobalt", "Cobalt"], ["crimson", "Crimson"], ["ivory", "Ivory"]]},
];
