"use strict";

// The rail's highlight slides from place to place like the other sliding pills (his ask, 2026-12-05: "can you make
// this a slider?"). Tap a place, or drag along the rail to open each place as you pass. The arrow keys move it too.
class RailPill {
    constructor(rail) {
        this.rail = rail;
        this.pill = document.createElement("span");
        this.pill.className = "rail_pill";
        this.pill.setAttribute("aria-hidden", "true");
        rail.prepend(this.pill);
        // Only the elements that decide where you are, so a board render (hundreds of class changes) costs nothing.
        const watch = new MutationObserver(() => this.update());
        for (const el of [document.documentElement, document.querySelector(".app"), ...["about_box", "customize_box",
            "new_game_box", "map_list", "map_editor"].map(id => document.getElementById(id))]) {
            if (el) watch.observe(el, {attributes: true, attributeFilter: ["class", "hidden", "open"]});
        }
        new ResizeObserver(() => this.update(true)).observe(rail);
        addEventListener("resize", () => this.update(true));
        rail.addEventListener("pointerdown", e => this.down(e));
        rail.addEventListener("pointermove", e => this.move(e));
        // Let go anywhere, even off the rail, ends the drag.
        for (const type of ["pointerup", "pointercancel"]) addEventListener(type, e => { if (e.pointerId === this.drag?.id) this.end(); });
        rail.addEventListener("lostpointercapture", () => this.end());
        this.update(true);
    }

    // Where you are: More, Theme or Maps when that page is open, else Play. Nothing in Analysis.
    place() {
        const open = id => document.getElementById(id)?.classList.contains("hidden") === false;
        if (document.querySelector(".app")?.classList.contains("tactics")) return "tactics";
        if (open("about_box")) return "about";
        if (document.getElementById("map_editor")?.open) return "maps";
        if (document.querySelector(".app")?.classList.contains("analyzing")) return "";
        if (open("customize_box")) return "look";
        if (open("new_game_box") && document.getElementById("map_list")?.hidden === false) return "maps";
        return "play";
    }

    update(now = false) {
        if (this.drag?.moved) return;
        const at = this.place();
        if (at !== this.at) this.rail.dataset.at = this.at = at;
        // Measured every time: Zen coming and going narrows the places on a phone without changing where you are.
        this.moveTo(at && this.rail.querySelector(`button[data-go="${at}"]`), now);
    }

    moveTo(button, now = false) {
        const pill = this.pill;
        if (!button?.offsetParent) {
            pill.classList.remove("on");
            this.box = null;
            return;
        }
        const box = [button.offsetLeft, button.offsetTop, button.offsetWidth, button.offsetHeight].join();
        if (box === this.box && !now) return;
        this.box = box;
        // The first time, or after a jump in layout, it appears in place instead of sliding there.
        const still = now || !pill.classList.contains("on");
        pill.classList.toggle("still", still);
        pill.classList.add("on");
        pill.style.width = button.offsetWidth + "px";
        pill.style.height = button.offsetHeight + "px";
        pill.style.transform = `translate(${button.offsetLeft}px, ${button.offsetTop}px)`;
        if (still) {
            void pill.offsetWidth;
            pill.classList.remove("still");
        }
    }

    down(e) {
        if (e.button !== 0 || !e.target.closest("button[data-go]")) return;
        this.drag = {x: e.clientX, y: e.clientY, id: e.pointerId, on: this.rail.querySelector(`button[data-go="${this.at}"]`)};
    }

    // Past a small move it is a drag: the pill follows, and each place opens as the pointer reaches it.
    move(e) {
        const drag = this.drag;
        if (!drag || e.pointerId !== drag.id) return;
        if (e.pointerType === "mouse" && !(e.buttons & 1)) return this.end();
        if (!drag.moved) {
            if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
            drag.moved = true;
            try { this.rail.setPointerCapture(e.pointerId); } catch (err) { /* a pointer that is already gone */ }
        }
        const button = this.buttonAt(e);
        if (!button || button === drag.on) return;
        drag.on = button;
        this.moveTo(button);
        button.click();
    }

    end() {
        if (!this.drag) return;
        this.drag = null;
        this.update();
    }

    // The place nearest the pointer along the rail: across on a phone, down on a computer. Zen is a mode, not a place.
    buttonAt(e) {
        const across = this.rail.offsetWidth > this.rail.offsetHeight, p = across ? e.clientX : e.clientY;
        let best = null, gap = Infinity;
        for (const b of this.rail.querySelectorAll("button[data-go]")) {
            if (b.dataset.go === "zen" || !b.offsetParent) continue;
            const r = b.getBoundingClientRect(), d = Math.abs(p - (across ? r.left + r.right : r.top + r.bottom) / 2);
            if (d < gap) { gap = d; best = b; }
        }
        return best;
    }
}

/*
* View part in the MVC pattern
*/
class View {
    constructor(controller, aiDevelopMode = false) {
        this.controller = controller;
        this.aiDevelopMode = aiDevelopMode;

        this._game = null;
        this.labs = labsOn();
        // Labs-only styles (the phone fixes at the end of style.css) key off this attribute.
        if (this.labs) document.documentElement.dataset.labs = "1";
        document.getElementById("labs_news").hidden = !this.labs;
        this.online = this.labs && typeof OnlineGames !== "undefined" ? new OnlineGames(this) : null;  // friend games (labs)
        this.setupType = "bot";
        this.playerStrips = ["top", "bottom"].map(side => document.querySelector(".player_panel." + side));
        this.playerRows = ["top", "bottom"].map(side => document.querySelector(".player_row." + side));
        this.fourOdds = document.getElementById("four_odds");
        this.seatList = false;
        this.localStart = document.getElementById("play_local");
        this.progressBarIntervalId = null;
        this.aiLevel = null;
        this.numOfMCTSSimulations = null;

        // Every slider's accent fill follows its knob (see View.paintRange).
        document.addEventListener("input", e => { if (e.target.type === "range") View.paintRange(e.target); }, true);
        setTimeout(() => document.querySelectorAll('input[type="range"]').forEach(View.paintRange));
        this.htmlBoardTable = document.getElementById("board_table");
        this.htmlBoardTable.addEventListener("click", e => this.snapToGroove(e), true);
        View.buildBoard(this.htmlBoardTable, 9);
        this.htmlPawns = [0, 1, 2, 3].map(i => {
            const pawn = document.createElement("div");
            pawn.id = "pawn" + i;
            pawn.className = "pawn pawn" + i + " hidden";
            return pawn;
        });
        // Your pawn shows where it can go only once you pick it, by a click or a drag, like lichess and chess.com
        // (his ask, 2026-12-05: "the player has to click their pawn to see these moves... make click/drag work like
        // how it does in lichess/chess.com"). Analysis has its own copy of this in analysis-board.js.
        this.pawnDrag = null;
        this.htmlBoardTable.addEventListener("pointerdown", e => this.livePawnDown(e));
        window.addEventListener("pointermove", e => this.livePawnMove(e));
        window.addEventListener("pointerup", e => this.livePawnUp(e));
        window.addEventListener("pointercancel", () => this.livePawnUp(null));
        document.addEventListener("keydown", e => { if (e.key === "Escape" && this.pawnPicked()) this.pickPawn(false); });
        this.htmlMessageBox = document.getElementById("message_box");
        
        this.htmlAboutBox = document.getElementById("about_box");
        this.htmlNewGameBox = document.getElementById("new_game_box");
        if (this.labs) this.htmlNewGameBox.dataset.labs = "1";
        this.htmlResultBox = document.getElementById("result_box");
        this.resultShownAt = null;  // history length when the result card last opened, so it opens once per finish

        this.button = {
            confirm: document.getElementById("confirm_button"),
            cancel: document.getElementById("cancel_button"),
            undo: document.getElementById("undo_button"),
            redo: document.getElementById("redo_button"),
            resign: document.getElementById("resign_button"),
            aiDo: document.getElementById("aido_button")
        };
        this.button.confirm.disabled = true;
        this.button.cancel.disabled = true;
        this.button.undo.disabled = true;
        this.button.redo.disabled = true;
        this.button.resign.disabled = true;
        this.button.aiDo.disabled = true;

        // Press twice to resign: the first press turns the button red, no popup (his ask, 2026-12-03). Early in a game
        // the same button reads Abort and drops the game instead (render sets which).
        this.disarmResign = View.pressTwice(this.button.resign, "Tap again", () => {
            View.removePreviousFadeInoutBox();
            View.cancelPawnClick();
            View.cancelWallShadows();
            if (this.button.resign.dataset.label === "Abort") this.controller.abort();
            else this.controller.resign();
        });
        // The bot's offer to give up: one tap either way, and the board stays playable meanwhile.
        this.giveUpOffer = document.getElementById("give_up_offer");
        document.getElementById("give_up_accept").onclick = () => {
            View.removePreviousFadeInoutBox();
            View.cancelPawnClick();
            View.cancelWallShadows();
            this.controller.acceptGiveUp();
        };
        document.getElementById("give_up_keep").onclick = () => this.controller.declineGiveUp();
        this.button.undo.onclick = () => {
            if (this.gameCompetitive) return;
            this.button.undo.disabled = true;
            this.button.redo.disabled = true;
            this.button.aiDo.disabled = true;
            this.button.confirm.disabled = true;
            this.button.cancel.disabled = true;
            View.removePreviousFadeInoutBox();
            View.cancelPawnClick();
            View.cancelWallShadows();
            this.controller.undo();
        };
        this.button.redo.onclick = () => {
            if (this.gameCompetitive) return;
            this.button.redo.disabled = true;
            this.button.undo.disabled = true;
            this.button.aiDo.disabled = true;
            this.button.confirm.disabled = true;
            this.button.cancel.disabled = true;
            View.cancelPawnClick();
            View.cancelWallShadows();
            this.controller.redo();
        };

        // New game card: pick a level (remembered between visits), then tap a pawn to start.
        this.levelOptions = {
            novice_level: ["Novice", 2500],
            average_level: ["Average", 7500],
            // Three steps between Average and Good, evenly spaced at laptop speed (his ask, 2026-12-16: "there is a big
            // skill gap between average and good... the fix isn't to change these bot difficulties, but to add more in
            // between"). The third entry marks a step: an unnamed stop on the slider, named under it.
            steady_level: ["Steady", 10000, true],
            solid_level: ["Solid", 12000, true],
            sharp_level: ["Sharp", 15000, true],
            good_level: ["Good", 20000],
            strong_level: ["Strong", 60000],
            // The new bot (bot.js) at full strength: searches for a fixed time instead of a rollout count.
            expert_level: ["Expert", "expert"]
        };
        // Labs: Perfect plays a solved small map from its table and never errs (solve-card.js unlocks it).
        if (this.labs && typeof SolveCard !== "undefined") this.levelOptions.perfect_level = ["Perfect", "perfect"];
        let savedLevel = null;
        try { savedLevel = localStorage.getItem("quoridorLevel"); } catch (e) { /* storage blocked */ }
        // One slider from Novice to Expert (his ask, 2026-12-05: "can bot level be a clean looking slider?").
        this.levelIds = Object.keys(this.levelOptions);
        this.levelTrack = new SlideTrack(document.getElementById("level_track"), this.levelIds.map(id => View.levelLabel(this.levelOptions[id])),
            i => this.selectLevel(this.levelIds[i]));
        this.wireBotPicker();
        // A first visit starts on Novice (his call, 2026-12-05: "novice for new players"); a saved level still wins.
        this.selectLevel(this.levelOptions[savedLevel] ? savedLevel : "novice_level");
        // Starting fences and head start belong to a color, White or Black, like a map's (his ask, 2026-12-05: "can you
        // make it White/Black to match?"). this.fences is {human: White's count, bot: Black's}, the shape a map's
        // counts already had; startNewGame turns it into yours and the bot's. 0-20 each, or unlimited (stored as 100,
        // shown as ∞); tapping a number types any count up to 99 (his ask, 2026-12-04).
        // Saved settings from before were yours and the bot's: an equal pair carries over, an odds pair goes back to even.
        this.standardFences = {human: 10, bot: 10};
        this.escapeFences = {human: View.UNLIMITED_FENCES, bot: View.UNLIMITED_FENCES};  // Escape starts unlimited (his pick)
        this.fourFences = {standard: 5, center: 5, escape: QMaps.defaultWalls(12, 12, 4)};
        this.headStart = 0;  // > 0: White's extra moves, < 0: Black's
        try {
            const saved = (localStorage.getItem("quoridorColorFences") || "").split(",").map(Number);
            const old = (localStorage.getItem("quoridorFences") || "").split(",").map(Number);
            if (saved.length === 2 && saved.every(View.validFences)) this.standardFences = {human: saved[0], bot: saved[1]};
            else if (old.length === 2 && old.every(View.validFences) && old[0] === old[1]) this.standardFences = {human: old[0], bot: old[0]};
            const escape = (localStorage.getItem("quoridorEscapeFences") || "").split(",").map(Number);
            if (escape.length === 2 && escape.every(View.validFences)) this.escapeFences = {human: escape[0], bot: escape[1]};
            const fourSaved = JSON.parse(localStorage.getItem("quoridorFourFences") || "{}");
            for (const key of Object.keys(this.fourFences)) {
                if (View.validFences(fourSaved[key])) this.fourFences[key] = fourSaved[key];
            }
            const head = Number(localStorage.getItem("quoridorColorHeadStart"));
            if (Number.isInteger(head) && Math.abs(head) <= 4) this.headStart = head;
        } catch (e) { /* storage blocked */ }
        for (const who of ["human", "bot"]) {
            View.wireFenceSlider(document.getElementById("fences_" + who), n => this.setFences(who, n));
        }
        // Same: one slider sets both sides. Unequal counts show the two sliders, with the box unticked.
        this.fencesSame = true;  // map-editor.js select() sets it again from the counts it loads
        View.wireFenceSlider(document.getElementById("fences_both"), n => this.setFences("both", n));
        this.fencesSameBox = document.getElementById("fences_same");
        this.fencesSameBox.onchange = () => {
            this.fencesSame = this.fencesSameBox.checked;
            if (this.fencesSame) this.setFences("both", this.fences.human);
            else this.renderFencePicker();
        };
        // Typed counts: a number up to 99, or ∞, "u" or anything bigger for unlimited.
        for (const [id, who] of [["ng_fences_w", "human"], ["ng_fences_b", "bot"]]) {
            View.wireTypedNumber(document.getElementById(id), text => {
                if (/^(∞|u|unl\w*)$/i.test(text)) return View.UNLIMITED_FENCES;
                if (!/^\d+$/.test(text)) return null;
                const n = Number(text);
                return n > View.MAX_TYPED_FENCES ? View.UNLIMITED_FENCES : n;
            }, n => this.setFences(this.fencesSame ? "both" : who, n), () => this.renderFencePicker());
        }
        this.headStartInput = document.getElementById("head_start_value");
        View.smoothRange(this.headStartInput, () => {
            this.headStart = Number(this.headStartInput.dataset.value);
            try { localStorage.setItem("quoridorColorHeadStart", this.headStart); } catch (e) { /* storage blocked */ }
            this.renderFencePicker();
        });
        for (const row of document.querySelectorAll(".ng_setting")) View.wireSettingRow(row);
        this.mapEditor = new MapEditor(this);
        // White and Black start a game at once. Challenge the bot is a mode you pick, then accept (his ask, 2026-12-05: "maybe
        // have it confirm before playing... if you click beat the bot, it locks it to Expert"). The taunt shows only
        // after the tap, since the challenge is a surprise.
        this.challenge = false;
        document.getElementById("play_first").onclick = () => this.startNewGame(true, this.numOfMCTSSimulations);
        document.getElementById("play_second").onclick = () => this.startNewGame(false, this.numOfMCTSSimulations);
        // The card is its own Accept: the first tap shows the taunt and turns it into Accept the challenge in the same
        // spot, the second starts the game, so a double click or double tap plays at once.
        const pick = this.startButton = document.getElementById("play_bot_picks");
        pick.onclick = () => {
            if (this.challenge) {
                this.botPicksSide();
                return;
            }
            this.setChallenge(true);
            pick.classList.remove("fresh");
            // On a phone I decline can sit below the fold, so bring it up, but only after a double tap's second tap
            // would have landed, so the card never slides out from under it.
            setTimeout(() => {
                if (this.challenge) this.declineButton.scrollIntoView({block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
            }, 400);
            try { localStorage.setItem("quoridorChallengeSeen", "1"); } catch (e) { /* storage blocked */ }
        };
        try { if (!localStorage.getItem("quoridorChallengeSeen")) pick.classList.add("fresh"); } catch (e) { /* storage blocked */ }
        this.declineButton = document.getElementById("ng_decline");
        this.declineButton.onclick = () => this.setChallenge(false);
        // Casual allows takebacks. Competitive locks in each move.
        try { this.competitive = localStorage.getItem("quoridorRules") === "competitive"; } catch (e) { this.competitive = false; }
        // The same sliding control as Bot level and Map (his ask, 2026-12-05: "for consistency").
        this.rulesTrack = new SlideTrack(document.getElementById("ng_rules_pick"), ["Casual", "Competitive"], i => {
            this.competitive = i === 1;
            try { localStorage.setItem("quoridorRules", this.competitive ? "competitive" : "casual"); } catch (e) { /* storage blocked */ }
            this.renderRules();
        });
        this.renderRules();
        this.setChallenge(false);
        const modes = [["bot", "Vs bot"], ["local-four", "4 players"]];
        if (this.labs) modes.splice(1, 0, ["local-two", "2 players"]);
        if (this.online) modes.push(["online", "Online"]);
        const picker = document.getElementById("ng_game_type");
        picker.hidden = false;
        this.modeIds = modes.map(([id]) => id);
        this.modeTrack = new SlideTrack(picker, modes.map(([, label]) => label), i => this.selectGameType(this.modeIds[i]));
        this.modeTrack.live = true;
        this.modeTrack.set(0);

        this.flipSetting = document.getElementById("ng_flip");
        this.hillSetting = document.getElementById("ng_hill");
        this.fourBotSettings = document.getElementById("ng_four_bots");
        this.fourBotSeats = document.getElementById("ng_bot_seats");
        this.fourBotLevel = document.getElementById("ng_four_level");
        this.fourBotSeats.onchange = () => this.updateFourBotSettings();
        if (this.labs) this.wireSeatList();
        try { this.flipSetting.checked = localStorage.getItem("quoridorFlipLocal") === "1"; } catch (e) { /* storage blocked */ }
        this.flipSetting.onchange = () => {
            try { localStorage.setItem("quoridorFlipLocal", this.flipSetting.checked ? "1" : "0"); } catch (e) { /* storage blocked */ }
        };
        this.hillSetting.onchange = () => this.selectGameType("local-four");
        this.localStart.onclick = () => this.startLocalGame();
        this.mapEditor.load();

        if (this.online) {
            // Online: the time setting, then a link for a friend. The board settings above are the game's.
            const times = OnlineGames.presets();
            let pick = 1;
            try { const saved = times.findIndex(t => t[0] === localStorage.getItem("quoridorOnlineTime")); if (saved >= 0) pick = saved; } catch (e) { /* storage blocked */ }
            const hint = document.getElementById("ng_online_hint");
            const showTime = () => { hint.textContent = OnlineGames.timeWords(times[pick][0]) + ". No takebacks or win % while you play."; };
            this.onlineTrack = new SlideTrack(document.getElementById("ng_online_time"), times.map(t => t[1]), i => {
                pick = i;
                try { localStorage.setItem("quoridorOnlineTime", times[i][0]); } catch (e) { /* storage blocked */ }
                showTime();
            });
            this.onlineTrack.set(pick);
            showTime();
            const create = document.getElementById("online_create");
            create.onclick = async () => {
                create.disabled = true;
                try { await this.online.create(times[pick][0]); } catch (e) { View.printNote("Couldn't reach the game server. Check your connection."); }
                create.disabled = !this.mapStartable;
            };
            document.getElementById("online_send").onclick = () => this.online.sendLink();
        }

        this.analysis = aiDevelopMode ? null : new AnalysisBoard(this);

        // Result card: rate how the level felt, then look at the board, analyze, or start again.
        this.htmlRatingButtons = Array.from(document.querySelectorAll("#rating_buttons button"));
        for (const b of this.htmlRatingButtons) {
            b.onclick = () => {
                const value = Number(b.dataset.value);
                if (this.controller.recorder) this.controller.recorder.rate(value);
                this.showRating(value);
            };
        }
        document.getElementById("result_close").onclick = () => {
            this.htmlResultBox.classList.add("hidden");
            this.enableUndoRedoButtonIfNecessary();
        };
        document.getElementById("result_new_game").onclick = () => this.showNewGameBox();

        // About sheet, with the saved games and the export button.
        document.getElementById("about_button").onclick = () => this.showAbout();
        const closeAbout = () => {
            this.htmlAboutBox.classList.add("hidden");
            if (this.aboutFromNewGame && !this.gameOn()) this.showNewGameBox();
        };
        document.getElementById("about_close_button").onclick = closeAbout;
        this.htmlAboutBox.onclick = (e) => { if (e.target === this.htmlAboutBox) closeAbout(); };
        document.getElementById("export_games_button").onclick = () => GameRecorder.exportAll();
        // Sending games (his ask, 2026-12-01): on by default, like the local server always was.
        // Your name (About > Settings): saved as you type, cleaned like a tester link's, shown in place of "You".
        const nameInput = document.getElementById("player_name_input");
        nameInput.placeholder = "Guest " + GameRecorder.guest().slice(0, 4);
        nameInput.value = GameRecorder.player() || "";
        const showName = () => {
            if (!this.isLocalGame()) this.playerStrips[1].querySelector(".player_name").textContent = GameRecorder.player() || "You";
        };
        if (this.labs) showName();
        nameInput.addEventListener("input", () => { GameRecorder.setPlayer(nameInput.value); showName(); });
        nameInput.addEventListener("change", () => { nameInput.value = GameRecorder.setPlayer(nameInput.value); showName(); });
        // Tap your own name under the board to change it (his ask, 2026-12-05: "can you make it easy to change your name
        // like possibly by just clicking on it?"). It sets the same name a ?from= tester link does. Enter or leaving the
        // field saves, Esc cancels, and an empty name goes back to "You". A shared game's sender isn't editable.
        const nameSpan = document.querySelector(".player_panel.bottom .player_name");
        nameSpan.addEventListener("click", () => {
            if (this.isLocalGame() || this.sharedName || nameSpan.hidden || nameSpan.classList.contains("shared")) return;
            const field = document.createElement("input");
            Object.assign(field, {type: "text", className: "player_name_edit", value: GameRecorder.player() || "",
                placeholder: "Your name", maxLength: 30, autocomplete: "nickname", enterKeyHint: "done"});
            field.setAttribute("aria-label", "Your name");
            field.spellcheck = false;
            let done = false;
            const finish = save => {
                if (done) return;
                done = true;
                if (save) nameInput.value = GameRecorder.setPlayer(field.value);
                field.remove();
                nameSpan.hidden = false;
                showName();
            };
            field.addEventListener("keydown", e => {
                e.stopPropagation();  // arrows and Z stay in the field
                if (e.key === "Enter") { e.preventDefault(); finish(true); }
                else if (e.key === "Escape") { e.preventDefault(); finish(false); }
            });
            field.addEventListener("blur", () => finish(true));
            nameSpan.hidden = true;
            nameSpan.after(field);
            field.focus();
            field.select();
        });
        const share = document.getElementById("share_games");
        share.checked = GameRecorder.sharing();
        // The save link needs the server copy, so it shows only while games are sent (2026-12-05).
        const saveNote = document.getElementById("save_link_note");
        saveNote.hidden = !share.checked;
        share.onchange = () => { GameRecorder.setSharing(share.checked); saveNote.hidden = !share.checked; };
        const saveCopy = document.getElementById("save_link_copy");
        saveCopy.onclick = async () => {
            const link = GameRecorder.saveLink();
            // This device now syncs, and sends what it has so the other one finds it.
            GameRecorder.setLinked();
            this.controller.recorder?.flushAll();
            try {
                await navigator.clipboard.writeText(link);
                saveCopy.textContent = "Sync link copied";
                setTimeout(() => { saveCopy.textContent = "Copy sync link"; }, 2000);
            } catch (e) { prompt("Copy your sync link", link); }
        };
        // Dark or light mode and the board's look live on the Customize page (his ask, 2026-12-04).
        this.customize = new Customize(this);
        document.getElementById("customize_button").onclick = () => this.showCustomize();
        this.pages = new Pages(this);
        document.getElementById("ng_howto").onclick = () => this.pages.openHowTo();
        // The welcome shows until it is closed or a game starts, and never to someone with saved games.
        const welcome = document.getElementById("welcome_card");
        const welcomed = () => {
            welcome.hidden = true;
            try { localStorage.setItem("quoridorWelcomed", "1"); } catch (e) { /* storage blocked */ }
        };
        try {
            welcome.hidden = !!localStorage.getItem("quoridorWelcomed") || Object.keys(GameRecorder.savedGames()).length > 0;
        } catch (e) { welcome.hidden = true; }
        document.getElementById("welcome_close").onclick = welcomed;
        document.getElementById("welcome_rules").onclick = () => { welcomed(); this.pages.openHowTo(); };
        // "Your games are saved... turn this off in About" (his ask, 2026-12-05): the link opens the Settings tab.
        document.getElementById("welcome_settings").onclick = e => {
            e.preventDefault();
            welcomed();
            this.showAbout();
            this.pages.showAboutTab("settings");
        };
        this.welcomed = welcomed;
        // The rail: Play, Theme, About, and Zen while a game is on (his calls, 2026-12-05: "you either are playing a game or
        // starting a new one", "remove play/zen as options when it never applies"). Play shows the game in progress, or
        // New game when there is none. One game at a time: a new one starts after this one ends (Abort or Resign).
        const rail = document.querySelector(".rail");
        if (rail && !aiDevelopMode) {
            this.tactics = new TacticsPage(this);
            rail.querySelector('[data-go="tactics"]').hidden = false;
        }
        // With a rail place focused, Up and Down move to the place above or below and open it, stopping at the ends (his ask,
        // 2026-12-05: "pressing up/down should go up to theme/play, or down"). Zen is a mode, not a place, so it is skipped.
        if (rail) rail.addEventListener("keydown", e => {
            const dir = {ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1}[e.key], here = e.target.closest?.("button[data-go]");
            if (!dir || !here || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            e.stopPropagation();  // not also a page turn in How to play, or a step in Analysis
            const places = [...rail.querySelectorAll("button[data-go]")].filter(b => b.dataset.go !== "zen" && !b.hidden && b.offsetParent);
            const next = places[places.indexOf(here) + dir];
            e.preventDefault();
            if (!next) return;
            next.click();
            next.focus();
        });
        if (rail) this.railPill = new RailPill(rail);
        if (rail) rail.onclick = (e) => {
            let go = e.target.closest("button[data-go]")?.dataset.go;
            if (!go) return;
            View.toTop();
            if (this.tactics?.opened) {
                if (go === "tactics") return;
                this.tactics.close();
                if (go === "play") return;
            }
            // Zen goes back to the board with everything else hidden.
            if (go === "zen") {
                this.pages.setZen(true);
                go = "play";
            }
            this.mapEditor.leave();
            // The rail stays in Analysis too, and any place in it leaves Analysis first.
            if (this.analysis?.positions) {
                if (go === "tactics" && this.analysis.onReturn) {
                    this.analysis.close(true);
                    return;
                }
                this.analysis.close(false);
                if (go === "play") return;
            }
            this.htmlAboutBox.classList.add("hidden");
            const customizing = !this.customize.box.classList.contains("hidden");
            if (go === "look") {
                if (!customizing) this.showCustomize();
                return;
            }
            if (go === "maps") {
                this.mapEditor.openPage();
                return;
            }
            if (customizing) this.closeCustomize();
            if (go === "tactics") this.tactics?.open();
            else if (go === "about") this.showAbout();
            else if (this.gameOn()) this.showGame();
            else if (this.htmlNewGameBox.classList.contains("hidden")) this.showNewGameBox();
            else this.mapEditor.closeList();  // Play from the Maps page
        };
        // When the keyboard closes, iPhone Safari can leave fixed bars where they sat above it. Scrolling in place makes
        // it place them again.
        document.addEventListener("focusout", () => setTimeout(() => {
            if (!document.activeElement?.matches("input, textarea, select")) window.scrollTo(window.scrollX, window.scrollY);
        }, 300));
        if (this.aiDevelopMode) {
            const onclickAiDoButton = function(e) {
                this._removePreviousRender();
                this.button.aiDo.disabled = true;
                this.button.confirm.disabled = true;
                this.button.cancel.disabled = true;
                View.cancelPawnClick();
                View.cancelWallShadows();
                this.controller.aiDo();
            };
            this.button.aiDo.onclick = onclickAiDoButton.bind(this);
            this.button.aiDo.classList.remove("hidden");
        }

        this.isHoverPossible = window.matchMedia("(hover: hover)").matches;
        this.pointerType = null;  // "mouse", "pen" or "touch": the last press, set in index.html

        this.initMoveConfirmation();
        if (!this.isHoverPossible) {
            this.setUIForTouchDevice();
        }
        if (!aiDevelopMode && this.labs) {
            fetch("data/rating-calibration.json").then(response => response.ok ? response.json() : null).then(calibration => {
                if (!calibration) return;
                this.ratingCalibration = calibration;
                this.renderPlayerRating();
                if (this.analysis?.positions && this.analysis.chances.length) this.analysis.renderReport();
            }).catch(() => { /* rating data unavailable */ });
            addEventListener("storage", event => {
                if (event.key !== "quoridorGames" && event.key !== null) return;
                this.playerRatingCache = null;
                this.renderPlayerRating();
            });
        }
    }

    set game(game) {
        if (this.botPicker) this.botPicker.hidden = true;
        this._game = game;
        const size = game?.size ?? 9, width = game?.width ?? size;
        View.buildBoard(this.htmlBoardTable, size, width);

        for (const wall of this.htmlBoardTable.querySelectorAll(".horizontal_wall, .vertical_wall")) wall.remove();
        this.markGameGoals(game);
    }

    isLocalGame(game = this.game) {
        return !!game?.type?.startsWith("local-");
    }

    // A level option [name, id, step] as a slider label: a step is an unnamed stop between two named levels.
    static levelLabel([name, , step]) {
        return step ? {text: name, step: true} : name;
    }

    static pawnColor(game, index) {
        return game?.board.pawns.length === 4 ? [0, 2, 1, 3][index] : index;
    }

    static pawnName(type, index) {
        return (type === "local-two" ? ["White", "Black"] : ["White", "Green", "Black", "Blue"])[index];
    }

    static seatName(game, index) {
        return View.pawnName(game.type, index) + (game.fourBots?.seats.includes(index) ? " Bot" : "");
    }

    static localResult(game) {
        if (game.draw) return "Draw";
        const name = View.seatName(game, game.winner.index);
        return game.fourBots && !game.winner.isHumanPlayer ? "Bots win (" + name + " finished first)!" : name + " wins!";
    }

    markGameGoals(game) {
        const table = this.htmlBoardTable, size = game?.size ?? 9, width = game?.width ?? size;
        const four = game?.board.pawns.length === 4;
        const humanIsLight = game?.board.pawns[0].isHumanSide;
        table.classList.toggle("human_light", !four && (!game || !!humanIsLight));
        table.classList.toggle("human_dark", !four && !!game && !humanIsLight);
        const goals = four ? {bottom: [], top: []} : QMaps.defaultGoals(size, width);
        if (!four && game) {
            for (const p of game.board.pawns) if (p.goals) goals[p.isHumanSide ? "bottom" : "top"] = p.goals;
        }
        View.markSquares(table, game?.barriers ?? [], goals);
        View.markFourGoals(table, four ? game.board.pawns.map(pawn => pawn.goals) : []);
    }

    // Seats whose goal is each square, keyed "row,col".
    static fourGoalSeats(goals) {
        const seatsBySquare = new Map();
        for (const [seat, squares] of goals.entries()) {
            for (const [r, c] of squares) {
                const key = r + "," + c, list = seatsBySquare.get(key) ?? [];
                if (!list.includes(seat)) list.push(seat);
                seatsBySquare.set(key, list);
            }
        }
        return seatsBySquare;
    }

    // Four-player goal squares are tinted like the 2-player goal rows (his ask, 2026-12-07: "why are the board goal
    // squares not consistent with the 2 player one?"): White's goal in the same light tint and Black's in the same dark
    // tint as 2 players, Green's and Blue's in their colors. A square that is two seats' goal is split corner to corner,
    // like a 2-player Center square, and the hill's center square is split four ways.
    static markFourGoals(table, goals) {
        table.classList.toggle("four_goals", goals.length > 0);
        for (const cell of table.querySelectorAll("[data-four-goals]")) delete cell.dataset.fourGoals;
        for (const [key, seats] of View.fourGoalSeats(goals)) {
            const [r, c] = key.split(",").map(Number);
            table.rows[r * 2].cells[c * 2].dataset.fourGoals = seats.sort((a, b) => a - b).join("");
        }
    }

    renderPlayers() {
        const game = this.game, four = game?.board.pawns.length === 4, local = this.isLocalGame();
        const tactics = this.analysis?.record?.type === "tactics";
        const table = this.htmlBoardTable;
        const online = this.controller.online?.s ? this.controller.online : null;
        // Black online sees the board turned around, so your pawn is at the bottom.
        const flipped = (!!game?.flipEachTurn && !this.analysis?.positions && !(game.winner ?? game.pawnOfTurn).isHumanSide)
            || (!!online && online.s.seat === 1 && !this.analysis?.positions)
            || View.switchedSides(game);
        table.classList.toggle("flipped", flipped);
        table.closest(".app").classList.toggle("four_players", four);
        const strips = [...this.playerStrips, document.getElementById("player_green"), document.getElementById("player_blue")];
        const seatList = !!(this.labs && four && !this.analysis?.positions);
        table.closest(".app").classList.toggle("four_seat_list", seatList);
        const order = seatList ? [strips[1], strips[2], strips[0], strips[3]] : strips;
        if (this.seatList !== seatList) {
            const [topRow, bottomRow] = this.playerRows;
            const chance = document.getElementById("win_chance");
            if (seatList) {
                topRow.append(...order);
                this.fourOdds.querySelector(".four_odds_labels").append(chance);
            } else {
                topRow.append(strips[0], strips[3]);
                bottomRow.append(strips[1], strips[2]);
                strips[1].insertBefore(chance, strips[1].querySelector(".walls_left"));
                this.fourOdds.hidden = true;
            }
            this.seatList = seatList;
        }
        strips[2].hidden = strips[3].hidden = !four;
        const originalTop = game && !game.board.pawns[0].isHumanSide ? 0 : 1;
        const top = flipped ? 1 - originalTop : originalTop;
        this.htmlWallNum = [];
        (seatList ? [0, 1, 2, 3] : four ? [2, 0, 1, 3] : [top, 1 - top]).forEach((index, i) => {
            const strip = order[i], name = strip.querySelector(".player_name");
            for (const el of strip.querySelectorAll(".pawn.symbol, .wall_num")) {
                el.classList.remove("pawn0", "pawn1", "pawn2", "pawn3");
                el.classList.add("pawn" + View.pawnColor(game, index));
            }
            if (online) strip.dataset.seat = index;
            else delete strip.dataset.seat;
            const seatBot = seatList && !game.board.pawns[index].isHumanPlayer;
            name.textContent = seatBot ? "Bot" : online ? online.label(index) : local ? View.seatName(game, index) : tactics ? View.pawnName("local-two", index)
                : i === 0 ? (game ? this.gameLevel + " AI" : "AI") : this.sharedName || GameRecorder.player() || "You";
            name.classList.toggle("shared", local || tactics || !!this.sharedName);
            if (seatBot) name.setAttribute("aria-label", View.seatName(game, index));
            else name.removeAttribute("aria-label");
            name.title = seatBot ? View.seatName(game, index) : i === 1 && !local && !tactics && !this.sharedName ? "Change your name" : "";
            const active = !!game && game.winner === null && !game.draw && game.pawnIndexOfTurn === index;
            strip.classList.toggle("active", active);
            if (local && active) strip.setAttribute("aria-current", "true");
            else strip.removeAttribute("aria-current");
            this.htmlWallNum[index] = strip.querySelector(".wall_num");
        });
        this.controller.online?.paint();
        this.renderPlayerRating();
    }

    renderPlayerRating() {
        if (!this.ratingCalibration) return;
        const label = document.getElementById("player_rating"), change = document.getElementById("player_rating_change");
        const current = this.controller.recorder?.rec;
        const visible = !this.isLocalGame() && !this.analysis?.positions && !this.tactics?.opened;
        const wasHidden = label.hidden;
        label.hidden = !visible;
        if (!visible) { change.hidden = true; return; }
        // Recorder saves on each ply. Recompute only on the game's start, outcome or rating eligibility change.
        const key = current && [current.id, current.result, current.resigned, current.botResigned,
            current.aborted, !!current.undos, !!current.redos].join("|");
        if (this.playerRatingCache?.key === key && !wasHidden) return;
        if (!this.playerRatingCache || this.playerRatingCache.key !== key) {
            this.playerRatingCache = {key, value: QRatings.playerRating(GameRecorder.savedGames(), this.ratingCalibration, current)};
        }
        const rating = this.playerRatingCache.value;
        label.textContent = rating.label;
        label.title = "Player rating, 95% interval " + rating.interval.map(Math.round).join(" to ");
        label.setAttribute("aria-label", label.title + (rating.provisional ? ", provisional " : ", ") + Math.round(rating.rating));
        change.hidden = rating.change === null;
        change.textContent = rating.change === null ? "" : (rating.change >= 0 ? "+" : "") + rating.change;
        change.title = "Player rating change";
    }

    get game() {
        return this._game;
    }
    
    initMoveConfirmation() {
        const setting = this.confirmMovesSetting = document.getElementById("confirm_moves");
        setting.parentElement.hidden = this.isHoverPossible && !navigator.maxTouchPoints;
        try { setting.checked = localStorage.getItem("quoridorConfirmMoves") !== "0"; } catch (e) { /* storage blocked */ }
        document.body.classList.toggle("no_move_confirm", !setting.checked);
        setting.onchange = () => {
            try { localStorage.setItem("quoridorConfirmMoves", setting.checked ? "1" : "0"); } catch (e) { /* storage blocked */ }
            document.body.classList.toggle("no_move_confirm", !setting.checked);
            this.button.cancel.click();
            this.showFirstHint(this.firstHintCanFence ?? null);
        };
    }

    // A finger tap previews a fence when confirmation is enabled. A mouse or pen on a hover device moves at once.
    get instantMove() {
        return !this.confirmMovesSetting.checked || (this.isHoverPossible && this.pointerType !== "touch");
    }

    setUIForTouchDevice() {
        this.confirmMovesSetting.parentElement.hidden = false;
        const onclickConfirmButton = function(e) {
            this.button.confirm.disabled = true;
            this.button.cancel.disabled = true;
            const clickedPawns = document.getElementsByClassName("pawn clicked");
            if (clickedPawns.length > 0) {
                const clickedPawn = clickedPawns[0];
                const row = clickedPawn.parentElement.parentElement.rowIndex / 2;
                const col = clickedPawn.parentElement.cellIndex / 2;
                View.cancelPawnClick();
                this.submitMove([[row, col], null, null]);
            } else {
                const horizontalWallShadows = document.getElementsByClassName("horizontal_wall shadow");
                const verticalWallShadows = document.getElementsByClassName("vertical_wall shadow");
                if (horizontalWallShadows.length > 0) {
                    const horizontalWallShadow = horizontalWallShadows[0];
                    const row = (horizontalWallShadow.parentElement.parentElement.rowIndex - 1) / 2;
                    const col = horizontalWallShadow.parentElement.cellIndex / 2;
                    View.cancelWallShadows();
                    this.submitMove([null, [row, col], null]);
                } else if (verticalWallShadows.length > 0) {
                    const verticalWallShadow = verticalWallShadows[0];
                    const row = verticalWallShadow.parentElement.parentElement.rowIndex / 2;
                    const col = (verticalWallShadow.parentElement.cellIndex - 1) / 2;
                    View.cancelWallShadows();
                    this.submitMove([null, null, [row, col]]);
                }
            }
        };
        const onclickCancelButton = function(e) {
            this.button.confirm.disabled = true;
            this.button.cancel.disabled = true;
            View.cancelPawnClick();
            View.cancelWallShadows();
        };
        
        this.button.confirm.onclick = onclickConfirmButton.bind(this);
        this.button.cancel.onclick = onclickCancelButton.bind(this);
    }

    // A press-twice button: the first press arms it (red, new label), the second within 3 seconds acts.
    // It replaces confirm() popups, which some installed apps never show (his report, 2026-12-03).
    // seconds > 0 counts down on the button, for a step that can't be undone (a tester missed a 3 s delete three times).
    static pressTwice(button, armedLabel, action, seconds = 0) {
        let timer = null, tick = null;
        button.dataset.label = button.textContent;  // the label to show when not armed; callers may change it
        const disarm = () => {
            clearTimeout(timer);
            clearInterval(tick);
            timer = null;
            button.textContent = button.dataset.label;
            button.classList.remove("armed");
        };
        button.addEventListener("click", () => {
            if (timer === null) {
                let left = seconds;
                const label = () => { button.textContent = armedLabel + (seconds ? " (" + left + ")" : ""); };
                label();
                button.classList.add("armed");
                timer = setTimeout(disarm, (seconds || 3) * 1000);
                if (seconds) tick = setInterval(() => { left--; label(); }, 1000);
                return;
            }
            disarm();
            action();
        });
        button.addEventListener("blur", disarm);
        return disarm;
    }

    // New game ends the game in progress as a resignation (his call, 2026-12-03: he thought it already did, and
    // unfinished games piled up).
    // White moves first and plays a map's bottom piece as drawn; Black plays its top piece, so the map is turned
    // around (side 2) to put your piece at the bottom of the screen (his call, 2026-12-05: "white goes first").
    startNewGame(isHumanPlayerFirst, numOfMCTSSimulations, botPick = null, options = {}) {
        const local = !!options.type;
        const four = options.type === "local-four" || options.type === "local-hill";
        const side = isHumanPlayerFirst ? 1 : 2;
        // An online game keeps going on the server: leaving it is not resigning it.
        if (this.controller.online) this.controller.online.detach();
        if (this.gameInProgress()) {
            if (this.controller.isLocalGame() || this.controller.canAbort()) this.controller.abort();
            else this.controller.resign();
        }
        this.welcomed?.();
        // The first two games show how to move under the status line.
        try {
            this.gamesStarted = Number(localStorage.getItem("quoridorGamesStarted") || 0) + 1;
            localStorage.setItem("quoridorGamesStarted", this.gamesStarted);
        } catch (e) { this.gamesStarted = 99; }
        this.setChallenge(false);
        this.htmlNewGameBox.classList.add("hidden");
        this.htmlResultBox.classList.add("hidden");
        this.resultShownAt = null;
        // Challenge the bot always plays Expert, whatever level is picked (his call, 2026-12-04: "yeah it should always play
        // expert"), so every win there is a real result against the strongest bot.
        if (botPick) [this.gameLevel, numOfMCTSSimulations] = this.levelOptions.expert_level;
        else this.gameLevel = local ? null : this.aiLevel;
        this.humanFirst = isHumanPlayerFirst;
        // Counts and head start are White's and Black's; the controller turns the counts into yours and the bot's.
        // Challenge the bot always plays Casual, since the taunt promises takebacks and its thought process.
        this.setCompetitive(!local && !botPick && this.competitive);
        // An online game brings its own board (options.board: the server's fences, map and head start).
        const board = options.board;
        const fourMap = this.labs ? (this.fourMap ?? this.mapEditor.fourModeMap()) : null;
        this.controller.startNewGame(isHumanPlayerFirst, numOfMCTSSimulations, four ? null : board ? board.fences : {...this.fences},
            four ? fourMap : board ? board.map : this.mapEditor.map, side,
            four ? 0 : board ? board.headStart : View.humanHeadStart(this.headStart, side), options);
        if (this.gameCompetitive && this.controller.recorder?.rec) {
            this.controller.recorder.rec.competitive = true;
            this.controller.recorder.save();
        }
        // The bot's pick shows in the status line for the first moves, so it isn't lost under "Your turn".
        this.botPickNote = botPick ? "Challenge the bot: it picked this side and thinks it wins " + Math.round(botPick.botChance * 100) + "%" : null;
        if (botPick && this.controller.recorder?.rec) {
            this.controller.recorder.rec.botPick = botPick;
            this.controller.recorder.save();
        }
        this.render();
    }

    selectGameType(type) {
        const index = this.modeIds.indexOf(type);
        if (index < 0) return;
        if (type !== "bot") this.cancelBotPick?.();
        this.setupType = type;
        const online = type === "online", local = type !== "bot" && !online, four = type === "local-four";
        this.modeTrack.set(index);
        this.setChallenge(false);
        this.htmlNewGameBox.dataset.gameType = type;
        document.getElementById("ng_local_actions").hidden = !local;
        document.getElementById("ng_online").hidden = !online;
        if (online) this.online.refreshList();
        document.getElementById("ng_flip_setting").hidden = type !== "local-two";
        document.getElementById("ng_hill_setting").hidden = !four || this.labs;
        this.fourBotSettings.hidden = !four || this.labs;
        this.mapEditor.syncSetup();
        this.updateFourBotSettings();
        this.localStart.disabled = !four && !this.mapStartable;
        this.previewMap();
    }

    selectFourMap(map) {
        if (!this.labs) return;
        this.fourMap = map ?? null;
        this.selectGameType("local-four");
    }

    wireSeatList() {
        const list = document.getElementById("ng_seat_list");
        const bots = this.fourBotSeats.value.split(",").map(Number);
        this.seatTracks = FourPlayerGame.sides.map((_, seat) => {
            const name = View.pawnName("local-four", seat);
            const row = document.createElement("div"), pawn = document.createElement("div");
            const label = document.createElement("span"), track = document.createElement("div");
            row.className = "ng_seat";
            pawn.className = "pawn symbol pawn" + [0, 2, 1, 3][seat];
            label.textContent = name;
            track.setAttribute("aria-label", name + " seat");
            row.append(pawn, label, track);
            list.append(row);
            const picker = new SlideTrack(track, ["Player", "Bot"], () => this.updateFourBotSettings());
            picker.set(Number(bots.includes(seat)));
            return picker;
        });
        this.fourStrengthTrack = new SlideTrack(document.getElementById("ng_strength_track"), ["Easy", "Hard"], i => {
            this.fourBotLevel.value = i ? "hard" : "easy";
        });
        this.fourStrengthTrack.set(Number(this.fourBotLevel.value === "hard"));
    }

    fourSeatBots() {
        return this.seatTracks ? this.seatTracks.flatMap((track, seat) => track.at ? [seat] : [])
            : this.fourBotSeats.value ? this.fourBotSeats.value.split(",").map(Number) : [];
    }

    updateFourBotSettings() {
        const count = this.fourSeatBots().length, four = this.setupType === "local-four";
        this.fourBotLevel.hidden = this.fourBotLevel.previousElementSibling.hidden = count === 0;
        document.getElementById("ng_seats").hidden = !four || !this.labs;
        document.getElementById("ng_four_options").hidden = !four || !this.labs || count === 0;
        document.getElementById("ng_seat_strength").hidden = count === 0;
        const rules = document.getElementById("ng_four_rules");
        rules.hidden = !four;
        if (this.labs) {
            rules.textContent = count === 2 ? "The bots win if either finishes first."
                : count === 3 ? "The bots win if any of them finishes first." : "";
            return;
        }
        const goal = this.hillSetting.checked ? "First to the center wins. 5 fences each."
            : "Race to the opposite edge. 5 fences each.";
        rules.textContent = count === 2 ? goal + " The bots win if either finishes first."
            : count === 3 ? goal + " The bots win if any of them finishes first." : goal;
    }

    startLocalGame() {
        const four = this.setupType === "local-four";
        const type = four && !this.labs && this.hillSetting.checked ? "local-hill" : this.setupType;
        const seats = four ? this.fourSeatBots() : [];
        const fourBots = seats.length ? {seats, level: this.fourBotLevel.value} : null;
        this.startNewGame(true, null, null, {type, flipEachTurn: !four && this.flipSetting.checked, fourBots});
    }

    playSelectedMap() {
        this.mapEditor.closeList();
        if (this.setupType.startsWith("local-")) this.startLocalGame();
        else this.startNewGame(this.humanFirst ?? true, this.numOfMCTSSimulations);
    }

    // The bot picks its side (his idea, 2026-12-04: "I design a map however I want... the bot looks and sees which side
    // wins, and then it'll play that side and then it'll make the winning moves... done means I can't design a map
    // that will ever beat your bot"). It looks at the start of all four setups (his pawn on either end of the map,
    // moving first or second, with the map's fence counts and his head-start setting) and gives him the one with his
    // lowest chance. Games record botPick, so the ones he wins are easy to find and study.
    // 0.17.66 (his ask, 12/5: "it should be able to spot when it's simple though and figure it out more quickly"):
    // - A map that looks the same from both ends, with equal fences and no head start, only asks who moves first.
    // - One quick look at every setup, all at once. A clear winner (every other setup SIDE_PICK_CLOSE worse) is picked.
    //   Otherwise every setup gets a deep look, all at once. It took four deep looks in a row before (20 s on 19x19).
    //   Deep looks only at the close ones weren't enough: on plain 19x19 the quick look gives moving first 62% and
    //   the deep one 41%, so a close call between the two ends can hide a flip in move order.
    // - On a symmetric map a close call goes to moving first, a free half step, with no deep look.
    // - Fence counts belong to the map's sides, so the side it picks carries that side's count (his ask, 12/5: "an
    //   asymmetric map can be balanced by giving one color more starting fences... the bot considers this offset").
    botPicksSide() {
        const button = this.startButton, label = button.querySelector(".ng_challenge_name");
        const map = this.mapEditor.map, f = this.fences, colorHead = this.headStart;
        // Each setup carries its color's fences and head start: White's as White, Black's as Black.
        const fencesFor = side => (side === 2 ? {human: f.bot, bot: f.human} : {human: f.human, bot: f.bot});
        const symmetric = (!map || QMaps.symmetric(map)) && f.human === f.bot && !colorHead;
        // Two setups: you play White (moves first) or Black (the map turned around, as startNewGame plays it).
        const options = [true, false].map(humanFirst => ({humanFirst, side: humanFirst ? 1 : 2}));
        document.getElementById("map_import_status").textContent = "";
        button.disabled = true;
        const pick = new AbortController();
        this.cancelBotPick = () => pick.abort();
        const look = (list, searches) => Promise.all(list.map(o => new Promise(resolve => {
            let worker;
            const cancel = () => done(0.5);
            const done = humanChance => {
                pick.signal.removeEventListener("abort", cancel);
                if (worker) worker.terminate();
                resolve({...o, humanChance});
            };
            try { worker = new Worker("js/analysis-worker.js"); } catch (e) { done(0.5); return; }
            pick.signal.addEventListener("abort", cancel, {once: true});
            worker.onmessage = ({data}) => done(data.humanChance);
            worker.onerror = () => done(0.5);
            worker.postMessage({humanFirst: o.humanFirst, fences: fencesFor(o.side), map: map ? {map, side: o.side} : null,
                headStart: View.humanHeadStart(colorHead, o.side), moves: [], single: true, searches});
        })));
        const byChance = (x, y) => x.humanChance - y.humanChance || (y.humanFirst ? 0 : 1) - (x.humanFirst ? 0 : 1);
        (async () => {
            label.textContent = "The bot is picking its side…";
            const quick = (await look(options, QAnalysis.QUICK_SEARCHES)).sort(byChance);
            if (pick.signal.aborted) return;
            let results = quick, best = quick[0];
            const close = quick.filter(o => o.humanChance - best.humanChance < View.SIDE_PICK_CLOSE);
            if (symmetric && close.length > 1) {
                best = close.find(o => !o.humanFirst) || best;  // the bot takes White
            } else if (close.length > 1) {
                label.textContent = "A close call, thinking longer…";
                results = (await look(options, QAnalysis.DEEP_SEARCHES)).sort(byChance);
                if (pick.signal.aborted) return;
                best = results[0];
            }
            button.disabled = false;
            this.startNewGame(best.humanFirst, this.numOfMCTSSimulations,
                {botChance: 1 - best.humanChance, options: results, symmetric});
        })().catch(() => {}).finally(() => {
            this.cancelBotPick = null;
            button.disabled = !this.mapStartable;
            this.setChallenge(this.challenge);
        });
    }

    // Pick up an unfinished saved game where it stopped (About > saved games > Continue).
    resumeGame(record) {
        if (!GameRecorder.canOpen(record, this.labs)) return;
        if (record.online) { this.online?.resume(record.online.id); return; }
        this.showSavedGame(record);
    }

    showSavedGame(record) {
        if (!GameRecorder.canOpen(record, this.labs)) return;
        for (const box of [this.htmlAboutBox, this.htmlNewGameBox, this.htmlResultBox]) box.classList.add("hidden");
        View.removePreviousFadeInoutBox();
        this.resultShownAt = null;
        const four = record.type === "local-four" || record.type === "local-hill";
        if (four) {
            const savedMap = record.map?.map?.players === 4 ? record.map.map : null;
            this.fourMap = savedMap;
            if (this.labs) {
                if (!savedMap) {
                    this.mapEditor.fourMode = record.type === "local-hill" ? "center" : "standard";
                } else {
                    const mode = this.mapEditor.matchFourMode(savedMap);
                    if (mode) {
                        this.fourMap = null;
                        this.mapEditor.fourMode = mode;
                        const w = savedMap.width ?? savedMap.size, h = savedMap.size;
                        this.mapEditor.fourModes[mode] = {w, h, split: w !== h};
                        this.fourFences[mode] = savedMap.walls.bottom;
                    }
                }
            }
            this.hillSetting.checked = record.type === "local-hill";
            const bots = FourPlayerGame.botSeats(record.fourBots);
            this.fourBotSeats.value = bots ? bots.seats.slice().sort().join(",") : "";
            this.fourBotLevel.value = bots?.level ?? "hard";
            this.seatTracks?.forEach((track, seat) => track.set(Number(!!bots?.seats.includes(seat))));
            this.fourStrengthTrack?.set(Number(this.fourBotLevel.value === "hard"));
        }
        this.selectGameType(four ? "local-four" : record.type ?? "bot");
        this.gameLevel = this.analysis ? this.analysis.levelName(record) : this.gameLevel;
        this.humanFirst = record.humanFirst;
        this.setCompetitive(!GameRecorder.isLocal(record) && !!record.competitive);
        // A saved game this version can't replay opens New game instead of a blank screen (v1.0.0 code review).
        try {
            this.controller.resumeGame(record);
        } catch (e) {
            console.warn("Could not resume the saved game", e);
            this.showNewGameBox();
        }
    }

    // A saved game's head start, which is yours (> 0) or the bot's.
    static headStartLabel(n) {
        return n > 0 ? "You +" + n : n < 0 ? "Bot +" + -n : "Even";
    }

    // New game's head start is White's (> 0) or Black's; the game gets it as yours or the bot's.
    static colorHeadStartLabel(n) {
        return n > 0 ? "White +" + n : n < 0 ? "Black +" + -n : "Even";
    }

    static humanHeadStart(colorHead, side) { return side === 2 ? -colorHead : colorHead; }

    // The stored value 100 represents unlimited fences.
    static fenceLabel(n, start = n) { return start >= View.UNLIMITED_FENCES ? "∞" : String(n); }

    static validFences(n) {
        return Number.isInteger(n) && n >= 0 && (n <= View.MAX_TYPED_FENCES || n === View.UNLIMITED_FENCES);
    }

    // How many times a game's record switched which pawn the player runs (level-only changes don't count).
    static sideFlips(rec) {
        let side = rec?.humanFirst === false ? 2 : 1, n = 0;  // pawn 0 starts as yours when you move first
        for (const s of rec?.switches ?? []) {
            if (s.side !== side) n++;
            side = s.side;
        }
        return n;
    }

    static switchedSides(game) {
        return game?.type === "bot" && game.pawn0.isHumanSide !== game.pawn0.isHumanPlayer;
    }

    // Your lead in moves if both pawns just walk their shortest paths from here: the steps the loser still needs when
    // the winner arrives (his ask, 2026-12-04: "4 moves behind kinda tells me more"). Fences are left out, so it is
    // exact once they can't change anything; the win chance next to it is the bot's guess that counts them.
    // An earlier version read the lead off the win chance, and it said "10+ moves behind" when he was 3 behind.
    static raceLead(game) {
        const you = game.board.pawns.find(p => p.isHumanSide), bot = game.board.pawns.find(p => !p.isHumanSide);
        if (!you || !bot || game.winner !== null) return null;
        // Walk it out with real pawn moves, so jumps count (his 5x5 game: a jump turned "1 ahead" into a loss).
        const g = Game.clone(game);
        for (let n = 0; n < 4 * g.size * g.width && g.winner === null; n++) {
            const pawn = g.pawnOfTurn, dist = g.distancesToGoal(pawn);
            const steps = g.getArrOfValidNextPositionTuples();
            if (!steps.length) return null;
            steps.sort((a, b) => dist[a[0]][a[1]] - dist[b[0]][b[1]]);
            g.doMove([steps[0], null, null], true);
        }
        if (g.winner === null) return null;
        const loser = g.board.pawns.find(p => p !== g.winner), left = g.distancesToGoal(loser)[loser.position.row][loser.position.col];
        return g.winner.isHumanSide !== View.switchedSides(game) ? left : -left;
    }

    static raceLabel(game) {
        const lead = View.raceLead(game);
        if (lead === null) return "";
        const n = Math.abs(lead);
        return "Race: " + n + (n === 1 ? " move " : " moves ") + (lead > 0 ? "ahead" : "behind");
    }

    // Fence sliders (his ask, 2026-12-03): 0 to 20, then ∞ at the far right.
    // Tapping the number types a count instead (his ask, 2026-12-04: "if i click on this number i can type in whatever
    // reasonable number i want"), 0 to 99, so he can step the bot from 20 fences toward unlimited.
    static wireFenceSlider(box, onChange) {
        const slider = box.querySelector("input[type=range]"), output = box.querySelector("output");
        View.smoothRange(slider, i => onChange(View.FENCE_STEPS[i]));
        if (!output) return;  // New game types its counts in the value column instead
        output.tabIndex = 0;
        output.title = "Type a number, 0 to " + View.MAX_TYPED_FENCES;
        output.setAttribute("role", "button");
        const edit = () => {
            if (box.querySelector(".fence_type")) return;
            const count = Number(box.dataset.count), field = document.createElement("input");
            Object.assign(field, {type: "text", inputMode: "numeric", className: "fence_type", maxLength: 2,
                value: count >= View.UNLIMITED_FENCES ? "" : String(count)});
            field.setAttribute("aria-label", slider.getAttribute("aria-label") + ", 0 to " + View.MAX_TYPED_FENCES);
            field.oninput = () => { field.value = field.value.replace(/\D/g, ""); };
            let done = false;
            const finish = keep => {
                if (done) return;
                done = true;
                const text = field.value, n = Number(text);
                field.remove();
                output.hidden = false;
                if (keep && text !== "" && Number.isInteger(n) && n <= View.MAX_TYPED_FENCES) onChange(n);
            };
            field.onkeydown = e => {
                if (e.key !== "Enter" && e.key !== "Escape") return;
                e.preventDefault();
                e.stopPropagation();  // Escape leaves the field, not the map editor
                finish(e.key === "Enter");
                output.focus();
            };
            field.onblur = () => finish(true);
            output.hidden = true;
            output.after(field);
            field.focus();
            field.select();
        };
        output.onclick = edit;
        output.onkeydown = e => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                edit();
            }
        };
    }

    static renderFenceStepper(box, count) {
        const slider = box.querySelector("input[type=range]"), label = View.fenceLabel(count);
        const unlimited = count >= View.UNLIMITED_FENCES;
        box.dataset.count = count;
        const output = box.querySelector("output");
        if (output) output.textContent = label;
        // A typed count past 20 rests the slider on 20, its last number; the far right stays ∞ only.
        View.setRange(slider, unlimited ? View.FENCE_STEPS.length - 1 : Math.min(count, 20));
        slider.setAttribute("aria-valuetext", unlimited ? "unlimited" : label);
    }

    scaleFourFences(key, oldH, oldW, newH, newW) {
        if (this.fourFences[key] !== QMaps.defaultWalls(oldH, oldW, 4)) return;
        this.fourFences[key] = QMaps.defaultWalls(newH, newW, 4);
        try { localStorage.setItem("quoridorFourFences", JSON.stringify(this.fourFences)); } catch (e) { /* storage blocked */ }
        this.renderFencePicker();
    }

    setFences(who, count, render = true) {
        if (this.mapEditor.isFourSetup()) {
            this.fourFences[this.mapEditor.fourMode] = count;
            try { localStorage.setItem("quoridorFourFences", JSON.stringify(this.fourFences)); } catch (e) { /* storage blocked */ }
            if (render) this.renderFencePicker();
            return;
        }
        if (who === "both") this.fences.human = this.fences.bot = count;
        else this.fences[who] = count;
        if (!this.mapEditor.customMap) {
            const key = this.mapEditor.modeKey() === "escape" ? "quoridorEscapeFences" : "quoridorColorFences";
            try { localStorage.setItem(key, this.fences.human + "," + this.fences.bot); } catch (e) { /* storage blocked */ }
        }
        if (render) this.renderFencePicker();
    }

    renderFencePicker() {
        const four = this.mapEditor?.isFourSetup();
        const sameLabel = this.fencesSameBox?.closest("label");
        const sep = document.getElementById("ng_fences_sep");
        const each = document.getElementById("ng_fences_each");
        const blackInput = document.getElementById("ng_fences_b");
        if (four) {
            const count = this.fourFences[this.mapEditor.fourMode];
            View.renderFenceStepper(document.getElementById("fences_both"), count);
            document.getElementById("fences_both").hidden = false;
            for (const who of ["human", "bot"]) document.getElementById("fences_" + who).hidden = true;
            if (sameLabel) sameLabel.hidden = true;
            document.getElementById("set_fences").classList.remove("split");
            View.showTyped(document.getElementById("ng_fences_w"), View.fenceLabel(count));
            if (sep) sep.hidden = true;
            if (blackInput) blackInput.hidden = true;
            if (each) each.hidden = false;
            document.getElementById("ng_fences_typed").title = "";
            this.previewMap();
            return;
        }
        if (sameLabel) sameLabel.hidden = false;
        if (sep) sep.hidden = false;
        if (blackInput) blackInput.hidden = false;
        if (each) each.hidden = true;
        const {human: white, bot: black} = this.fences;
        for (const who of ["human", "bot"]) View.renderFenceStepper(document.getElementById("fences_" + who), this.fences[who]);
        if (white !== black) this.fencesSame = false;
        View.renderFenceStepper(document.getElementById("fences_both"), white);
        if (this.fencesSameBox) {
            this.fencesSameBox.checked = this.fencesSame;
            document.getElementById("fences_both").hidden = !this.fencesSame;
            for (const who of ["human", "bot"]) document.getElementById("fences_" + who).hidden = this.fencesSame;
            document.getElementById("set_fences").classList.toggle("split", !this.fencesSame);
        }
        View.showTyped(document.getElementById("ng_fences_w"), View.fenceLabel(white));
        View.showTyped(document.getElementById("ng_fences_b"), View.fenceLabel(black));
        const label = View.colorHeadStartLabel(this.headStart);
        document.getElementById("ng_head_value").textContent = label;
        View.setRange(this.headStartInput, this.headStart);
        this.headStartInput.setAttribute("aria-valuetext", label);
        // Odds and map games stay out of ratings; said on the value, not as a line of its own.
        const map = this.mapEditor.map, odds = this.headStart || white !== 10 || black !== 10;
        document.getElementById("ng_fences_typed").title = map ? "Map game, not rated" : odds ? "Odds game, not rated" : "";
        this.previewMap();
    }

    // A slider whose thumb glides with the pointer while its value moves in whole steps (his bug, 2026-12-05: "it'll
    // switch rapidly between even and black +1 if you're in the middle... it doesn't feel smooth"). The value changes
    // only once the thumb is well past halfway to the next step, so a shaky hand at a boundary doesn't flip it back and
    // forth; letting go snaps the thumb onto the value. onValue gets the new value; input.dataset.value holds it.
    static smoothRange(input, onValue) {
        const step = Number(input.step) || 1, min = Number(input.min), max = Number(input.max);
        input.step = "any";
        input.dataset.step = step;
        input.dataset.value = input.value;
        const send = v => {
            if (v === Number(input.dataset.value)) return;
            input.dataset.value = v;
            onValue(v);
        };
        input.addEventListener("input", () => {
            const at = (Number(input.value) - min) / step, now = (Number(input.dataset.value) - min) / step;
            if (Math.abs(at - now) >= 0.65) send(min + Math.round(at) * step);
        });
        const snap = () => {
            delete input.dataset.held;
            input.value = input.dataset.value;
            View.paintRange(input);
        };
        input.addEventListener("pointerdown", () => { input.dataset.held = "1"; });
        input.addEventListener("change", snap);
        input.addEventListener("pointerup", snap);
        input.addEventListener("pointercancel", snap);
        input.addEventListener("keydown", e => {
            const dir = {ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1}[e.key];
            if (!dir) return;
            e.preventDefault();
            const v = Math.max(min, Math.min(max, Number(input.dataset.value) + dir * step));
            input.value = v;
            View.paintRange(input);
            send(v);
        });
        View.paintRange(input);
    }

    // Sets a smooth slider's value, leaving the thumb alone while it is held.
    static setRange(input, v) {
        input.dataset.value = v;
        if (!input.dataset.held) input.value = v;
        View.paintRange(input);
    }

    // How far along a slider is, for its accent-colored fill (style.css draws the track).
    // A new page or tab starts at the top. This also keeps the phone's bottom bar pinned: Safari on an iPhone (iOS 26)
    // could leave it partway up the screen when a scrolled long page (How to play) gave way to a short one (Games),
    // with empty space below it (his report, 2026-12-05).
    static toTop() {
        requestAnimationFrame(() => window.scrollTo(0, 0));
    }

    static paintRange(input) {
        const min = Number(input.min) || 0, max = Number(input.max), span = (Number.isFinite(max) ? max : 100) - min;
        input.style.setProperty("--fill", (span ? (Number(input.value) - min) / span * 100 : 0) + "%");
    }

    // A number typed in a New game value column. Each keystroke that makes a usable value applies it, so the slider
    // and board follow; leaving the field (or Enter) shows the value as kept, and Escape puts the old one back.
    static wireTypedNumber(input, parse, apply, render) {
        let before = "";
        input.onfocus = () => { before = input.value; input.select(); };
        input.oninput = () => {
            const n = parse(input.value.trim());
            if (n !== null) apply(n);
        };
        input.onkeydown = e => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Escape") {
                input.value = before;
                input.oninput();
            }
            input.blur();
        };
        input.onblur = () => {
            const n = parse(input.value.trim(), true);
            if (n !== null) apply(n);
            render();
        };
    }

    // Shows a value in a typed field, unless it is being typed in.
    static showTyped(input, text) {
        if (document.activeElement !== input) input.value = text;
    }

    // One of New game's Size, Fences and Head start lines. With a mouse, pointing at it opens it and its sliders work
    // at once; leaving closes it after a moment, but not while a slider is held (his ask, 2026-12-05: "you should be
    // able to slide it without having to click"). A click on its name or value keeps it open until the next click;
    // on a touch screen that tap is the only way.
    static wireSettingRow(row) {
        const inline = row.querySelector(".ng_set_inline"), buttons = row.querySelectorAll(".ng_set_label, button.ng_set_value, .ng_set_toggle");
        let pinned = false, held = false, timer = null;
        const set = open => {
            row.classList.toggle("open", open);
            inline.inert = !open;
            for (const b of buttons) b.setAttribute("aria-expanded", open);
        };
        row.closeSetting = () => { pinned = false; set(false); };
        for (const b of buttons) b.onclick = () => { pinned = !pinned; set(pinned); };
        // Typing a value opens the line and keeps it open, like a click.
        row.addEventListener("focusin", e => {
            if (!e.target.matches(".ng_num")) return;
            pinned = true;
            set(true);
        });
        if (!MapEditor.canHover()) return;
        row.addEventListener("mouseenter", () => { clearTimeout(timer); set(true); });
        row.addEventListener("mouseleave", () => {
            clearTimeout(timer);
            timer = setTimeout(() => { if (!pinned && !held && !row.matches(":hover")) set(false); }, 450);
        });
        inline.addEventListener("pointerdown", () => { held = true; });
        window.addEventListener("pointerup", () => {
            if (!held) return;
            held = false;
            if (!row.matches(":hover")) row.dispatchEvent(new Event("mouseleave"));
        });
    }

    // While the New game card is open (or before the first game), the board shows the map it will start on, with its
    // fences, goals and starting fence counts (TODO 14: it used to be a blank 9x9 whatever was picked).
    // Draws the chosen map, or (hover = a map, or null for Standard) the one under the pointer in the map list.
    previewMap(hover) {
        if (!this.htmlNewGameBox || !this.mapEditor || this.analysis?.positions) return;
        if (hover === undefined && this.levelOptions?.perfect_level) (this.solveCard ||= new SolveCard(this)).refresh();
        // A game still being played keeps its board (the bot may move while the card is open).
        const game = this._game;
        if (game && (game.winner === null && !game.draw && !this.gameClosed() || this.htmlNewGameBox.classList.contains("hidden"))) return;
        const table = this.htmlBoardTable;
        table.classList.remove("flipped");
        this.htmlPawns.forEach(pawn => pawn.classList.add("hidden"));
        const inFour = this.setupType === "local-four" && this.mapEditor.list.hidden;
        const setupFour = hover === undefined && inFour;
        const shown = hover === undefined
            ? setupFour ? (this.labs ? this.fourMap ?? this.mapEditor.fourModeMap() : null) : this.mapEditor.map
            : hover;
        const map = shown ? QMaps.clean(shown) : null;
        if (setupFour || this.labs && (map?.players === 4 || inFour && map === null)) {
            const type = setupFour && !this.labs && this.hillSetting.checked ? "local-hill" : "local-four";
            const preview = new FourPlayerGame(type, {map});
            View.buildBoard(table, preview.size, preview.width);
            this._removePreviousRender();
            for (const wall of table.querySelectorAll(".horizontal_wall, .vertical_wall")) wall.remove();
            this.markGameGoals(preview);
            for (const [t, r, c] of preview.mapFences) View.addWall(table, t, r, c, true);
            this._renderPawnPositions(preview);
            return;
        }
        const fences = hover === undefined ? this.fences : map ? {human: map.walls.bottom, bot: map.walls.top} : this.standardFences;
        const size = map?.size ?? 9, width = map?.width ?? size;
        View.buildBoard(table, size, width);
        this._removePreviousRender();
        for (const el of table.querySelectorAll(".horizontal_wall, .vertical_wall")) el.remove();
        table.classList.add("human_light");
        table.classList.remove("human_dark");
        View.markFourGoals(table, []);
        View.markSquares(table, map?.barriers ?? [], map?.goals ?? QMaps.defaultGoals(size, width));
        for (const [t, r, c] of map?.fences ?? []) View.addWall(table, t, r, c, true);
        const mid = Math.floor(width / 2), starts = [map?.bottom ?? [size - 1, mid], map?.top ?? [0, mid]];
        starts.forEach(([r, c], i) => {
            this.htmlPawns[i].classList.remove("pawn0", "pawn1", "pawn2", "pawn3");
            this.htmlPawns[i].classList.add("pawn" + i);
            table.rows[r * 2].cells[c * 2].appendChild(this.htmlPawns[i]);
            this.htmlPawns[i].classList.remove("hidden");
        });
        this.playerStrips.forEach((strip, i) => {
            for (const el of strip.querySelectorAll(".pawn.symbol, .wall_num")) {
                el.classList.remove("pawn0", "pawn1");
                el.classList.add("pawn" + (1 - i));
            }
            strip.classList.remove("active");
            View.renderFenceCount(strip.querySelector(".wall_num"), i ? fences.human : fences.bot);
        });
        this.playerStrips[0].querySelector(".player_name").textContent = this.aiLevel ? this.aiLevel + " AI" : "AI";
        document.getElementById("win_chance").classList.add("hidden");
    }

    // One fence count per player: pips for up to 20 fences left, the number past that (a typed 30) and ∞ for a side
    // that started unlimited. start is that side's starting count.
    static renderFenceCount(num, left, start = left, compact = false) {
        const unlimited = start >= View.UNLIMITED_FENCES;
        num.textContent = View.fenceLabel(left, start) + (compact ? "" : left === 1 && !unlimited ? " fence" : " fences");
        const box = num.parentElement;
        box.dataset.left = unlimited ? "unlimited" : left > 20 ? "many" : left;
        box.setAttribute("aria-label", (unlimited ? "Unlimited" : left) + (left === 1 ? " fence left" : " fences left"));
        box.querySelector(".wall_pips").innerHTML = unlimited || left > 20 ? "" : "<i></i>".repeat(left);
    }

    // Reuse the New game track without changing the player's next-game preference.
    wireBotPicker() {
        const button = this.button.bot = document.getElementById("bot_button");
        const picker = this.botPicker = document.getElementById("bot_picker");
        const levels = Object.values(this.levelOptions), c = this.controller;
        const track = new SlideTrack(document.getElementById("bot_track"), levels.map(View.levelLabel),
            i => c.changeBot(levels[i][1]));
        const close = () => {
            picker.hidden = true;
            button.focus({preventScroll: true});
        };
        document.getElementById("bot_done").onclick = close;
        document.getElementById("switch_sides").onclick = () => {
            close();
            c.changeBot(c.numOfMCTSSimulations, true);
        };
        picker.onkeydown = e => { if (e.key === "Escape") close(); };
        this.htmlBoardTable.addEventListener("pointerdown", () => { picker.hidden = true; });
        button.onclick = async () => {
            if (!c.canChangeBot()) return;
            this.disarmResign();
            picker.hidden = false;
            const at = levels.findIndex(([, value]) => value === c.numOfMCTSSimulations);
            const checkPerfect = this.levelOptions.perfect_level && c.numOfMCTSSimulations !== "perfect";
            track.setCount(checkPerfect ? levels.length - 1 : levels.length);
            track.set(Math.max(0, at));
            track.buttons[track.at].focus({preventScroll: true});
            // New game's preview can be a different map. Check this game's actual start.
            const start = c.gameHistory[0];
            if (checkPerfect && c.map && start.size * start.width - start.barriers.length <= 32) {
                try {
                    const solved = await QSolveMap.solvedInfo(QEngineAny.State.fromOriginal(start));
                    if (solved && c.gameHistory?.[0] === start) track.setCount(levels.length);
                } catch (e) { /* No local table available. */ }
            }
        };
    }

    selectLevel(id) {
        if (id === "perfect_level" && !this.solveCard?.solved) id = "expert_level";
        this.levelId = id;
        [this.aiLevel, this.numOfMCTSSimulations] = this.levelOptions[id];
        this.renderLevel();
        try { localStorage.setItem("quoridorLevel", id); } catch (e) { /* storage blocked */ }
        this.previewMap();
    }

    // The challenge slides the level to Expert and greys out the rest (his ask, 2026-12-05: "it should slide from
    // whatever difficulty you're at to expert, then grey the other levels out"); the picked level comes back when it's off.
    renderLevel() {
        const expert = this.levelIds.indexOf("expert_level"), perfect = this.levelIds.indexOf("perfect_level");
        if (this.challenge) this.levelTrack.set(expert, this.levelIds.map((_, i) => i).filter(i => i !== expert));
        else this.levelTrack.set(this.levelIds.indexOf(this.levelId), perfect >= 0 && !this.solveCard?.solved ? [perfect] : []);
        document.getElementById("level_lock").hidden = !this.challenge;
    }

    // With an empty My maps there is nothing to play, so the start buttons wait (dimmed, in place).
    setStartable(on) {
        this.mapStartable = on;
        this.localStart.disabled = !on && this.setupType !== "local-four";
        for (const id of ["play_first", "play_second", "play_bot_picks", "online_create"]) {
            if (!document.getElementById(id)) continue;
            const b = document.getElementById(id);
            b.disabled = !on;
            b.title = on ? "" : "Make a map first, or pick another map";
        }
    }

    // Declining brings back the level picked before (renderLevel slides back to it).
    setChallenge(on) {
        this.challenge = on;
        this.htmlNewGameBox.classList.toggle("challenge", on);
        const pick = this.startButton;
        pick.classList.toggle("selected", on);
        document.getElementById("ng_taunt").hidden = !on;
        this.declineButton.hidden = !on;
        if (!pick.disabled) {
            pick.querySelector(".ng_challenge_name").textContent = on ? "Accept the challenge" : "Challenge the bot";
            pick.querySelector("small").textContent = on ? "The bot picks the sides" : "Think you can win?";
        }
        this.renderLevel();
    }

    renderRules() {
        this.rulesTrack.set(this.competitive ? 1 : 0);
        document.getElementById("ng_rules_hint").textContent = this.competitive
            ? "No takebacks." : "";
    }

    // Competitive locks in each move.
    setCompetitive(on) {
        this.gameCompetitive = on;
        document.body.classList.toggle("competitive", on);
    }

    // A game on the board that hasn't ended, even before its first move.
    gameOn() {
        return this.game !== null && this.game !== undefined && this.game.winner === null && !this.game.draw && !this.gameClosed();
    }

    gameInProgress() {
        return this.game !== null && this.game.winner === null && !this.game.draw && !this.gameClosed()
            && this.controller.gameHistory.length > 1;
    }

    // A resign ends a game for good, whoever resigned: no undo, redo or second resign.
    gameClosed() {
        return this.controller.resigned || this.controller.botResigned;
    }

    // After Abort: an empty board under New game, as when the app opens.
    gameAborted() {
        this.game = null;
        this.giveUpOffer.hidden = true;
        this.adjustProgressBar(0);
        this.renderBoard();
        this.printMessage("Game aborted");
        this.showNewGameBox();
    }

    // Zen shows only while a game is on (his ask, 2026-12-05: "remove play/zen as options when it never applies").
    // The game in progress, with every card closed.
    showGame() {
        this.mapEditor.closeList();
        this.htmlNewGameBox.classList.add("hidden");
        this.htmlResultBox.classList.add("hidden");
        this.game = this.controller.game;
        this.render();
    }

    // The Maps page, a page of the New game card, over whatever was showing (a game keeps going under it).
    showMapsPage() {
        if (this.analysis?.positions) this.analysis.close(false);
        this.htmlAboutBox.classList.add("hidden");
        this.customize.box.classList.add("hidden");
        this.htmlResultBox.classList.add("hidden");
        View.removePreviousFadeInoutBox();
        this.renderRail();
        this.htmlNewGameBox.classList.remove("hidden");
        this.previewMap();
    }

    renderRail() {
        document.querySelector(".app")?.classList.toggle("game_on", this.gameOn());
    }

    showNewGameBox() {
        this.renderRail();
        this.mapEditor?.closeList();
        this.button.undo.disabled = true;
        this.button.redo.disabled = true;
        this.button.resign.disabled = true;
        View.removePreviousFadeInoutBox();
        this.htmlResultBox.classList.add("hidden");
        this.htmlNewGameBox.classList.remove("hidden");
        this.previewMap();
    }

    // Customize takes New game's place: the board stays as the live preview. With no game going, the preview gets two
    // sample fences so the fence color shows; they go when the board is drawn again.
    showCustomize() {
        this.customizeFromNewGame = !this.htmlNewGameBox.classList.contains("hidden") || this.game === null;
        for (const box of [this.htmlAboutBox, this.htmlNewGameBox, this.htmlResultBox]) box.classList.add("hidden");
        this.htmlCustomizeBox = this.customize.box;
        this.htmlCustomizeBox.classList.remove("hidden");
        if (this.customizeFromNewGame && !this.gameInProgress() && !this.htmlBoardTable.querySelector(".horizontal_wall:not(.map_fence), .vertical_wall:not(.map_fence)")) {
            const size = this.htmlBoardTable.rows.length >> 1, width = this.htmlBoardTable.rows[0].cells.length >> 1;
            const mid = Math.max(1, (size >> 1) - 1), col = Math.max(0, (width >> 1) - 2);
            View.addWall(this.htmlBoardTable, "h", mid, col, false);
            View.addWall(this.htmlBoardTable, "v", mid, Math.min(width - 2, col + 2), false);
        }
        this.customize.render();
    }

    closeCustomize() {
        this.customize.box.classList.add("hidden");
        if (this.customizeFromNewGame) this.showNewGameBox();
    }

    showAbout() {
        this.htmlAboutBox.scrollTop = 0;
        // Challenge the bot games he won are bug reports (his rule, 2026-12-04), so their count is shown up front.
        const beat = Object.values(GameRecorder.savedGames()).filter(r => r.botPick && r.result && !r.switches?.length);
        const won = beat.filter(r => r.result === "human" && !r.resigned).length;
        document.getElementById("saved_games_count").textContent = GameRecorder.describeSaved()
            + (beat.length ? " Challenge the bot: you won " + won + " of " + beat.length + "." : "");
        const player = GameRecorder.player();
        document.getElementById("guest_id").textContent = "guest " + GameRecorder.guest().slice(0, 8)
            + (player ? ", and the name " + player + " from your tester link" : "");
        if (this.analysis) this.analysis.showSavedGames();
        this.showVersions();
        // About is part of the page now (round 3), in the same place as New game and Customize.
        // Closing About goes back to where you were: New game, or the board (his ask, 2026-12-05).
        this.aboutFromNewGame = !this.htmlNewGameBox.classList.contains("hidden") || this.game === null
            || (!this.customize.box.classList.contains("hidden") && this.customizeFromNewGame);
        for (const box of [this.htmlNewGameBox, this.customize.box, this.htmlResultBox]) box.classList.add("hidden");
        this.mapEditor?.closeList();
        this.htmlAboutBox.classList.remove("hidden");
    }

    // Older versions, from versions.json (written by harness/build-site.js on deploy; absent when run locally).
    showVersions() {
        fetch("versions.json", {cache: "no-store"}).then(r => (r.ok ? r.json() : null)).then(list => {
            if (!Array.isArray(list) || list.length < 2) return;
            const links = list.map((v, i) => {
                const a = document.createElement("a");
                a.href = v.path;
                a.textContent = "v" + v.version + (i === 0 ? " (this one)" : "");
                a.title = v.date + (v.notes && v.notes.length ? " · " + v.notes[0] : "");
                if (i === 0) a.className = "current";
                return a;
            });
            // The newest few show; the rest open on a tap (his ask, 2026-12-05: "have this expand/contract... that way
            // it doesn't show all these unless the player chooses to expand").
            document.getElementById("versions_list").replaceChildren(...links.slice(0, View.RECENT_VERSIONS));
            const more = document.getElementById("versions_more"), older = links.slice(View.RECENT_VERSIONS);
            more.querySelector("summary").textContent = "Older versions (" + older.length + ")";
            more.querySelector(".versions_links").replaceChildren(...older);
            more.hidden = !older.length;
            // His ask (2026-12-05): "make sure you're on the version that has X". The newest version's headlines.
            const now = document.getElementById("versions_now"), notes = list[0].notes || [];
            now.textContent = notes.length ? "This one (v" + list[0].version + "): " + notes.join(" ") : "";
            now.hidden = !notes.length;
            document.getElementById("versions_section").hidden = false;
        }).catch(() => { /* offline or local: no list */ });
    }

    showResult(humanWon) {
        this.renderRail();
        const level = this.gameLevel;
        const rec = this.controller.recorder && this.controller.recorder.rec;
        // Maps and head starts show the margin too (his ask, 2026-12-03); odds games still stay out of the averages.
        const m = this.gameClosed() ? null : View.winMargin(this.game);
        const by = m ? " by " + m + (m === 1 ? " step" : " steps") : "";
        let message = this.controller.resigned ? "You resigned"
            : this.controller.botResigned ? level + " AI resigned. You win!"
            : humanWon ? "You win" + by + "!" : level + " AI wins" + by;
        document.getElementById("rate_level").textContent = level;
        const local = this.isLocalGame(), four = this.game.board.pawns.length === 4;
        // His ask (2026-12-15): "make it show how many times you flip sides and still lose".
        const flips = View.sideFlips(rec), flipLine = document.getElementById("result_flips");
        flipLine.hidden = !flips || humanWon || local || !!this.controller.online?.s;
        flipLine.textContent = "You switched sides " + flips + (flips === 1 ? " time" : " times") + " and still lost.";
        if (local) message = four ? View.localResult(this.game)
            : View.pawnName(this.game.type, this.game.winner.index) + " wins" + by + "!";
        if (this.controller.online?.s) message = this.controller.online.resultMessage();
        document.getElementById("result_message").textContent = message;
        const review = document.getElementById("result_analyze");
        review.hidden = !rec;
        review.textContent = four ? "Review game" : "Analyze game";
        this.htmlResultBox.querySelector(".result_analyze_hint").hidden = four;
        this.htmlResultBox.classList.toggle("unrated", local || !!rec && !GameRecorder.canRate(rec));
        this.showRating(rec && rec.rating ? rec.rating.value : null);
        this.htmlResultBox.classList.remove("hidden");
    }

    // How many steps the loser still needed when the game ended, or null while it is still going.
    // A short speed check in its own worker when the page opens (his idea, 2026-12-01). Below 10,000 searches a
    // second (his phone does about 7,000; this laptop about 85,000), Strong and Expert search much less per move,
    // so the new-game card says so. The rate is also saved with each game (speed), to learn from later.
    measureDeviceSpeed() {
        let w;
        try { w = new Worker("js/bench-worker.js"); } catch (e) { return; }
        this.speedWorker = w;
        w.onmessage = e => {
            w.terminate();
            this.speedWorker = null;
            const rate = e.data && e.data.rate;
            if (!rate) return;
            self.QDeviceRate = rate;
            if (rate >= 10000) return;
            const note = document.getElementById("slow_device_note");
            const shown = (Math.round(rate / 1000) * 1000 || rate).toLocaleString("en-US");
            note.textContent = `This device runs the bot at about ${shown} positions a second, so Strong and Expert play weaker here than on a fast computer.`;
            note.classList.remove("hidden");
        };
        w.onerror = () => { w.terminate(); this.speedWorker = null; };
        w.postMessage({quick: true});
    }

    static winMargin(game) {
        if (game.winner === null) return null;
        return game.winMargin?.() ?? null;
    }

    showRating(value) {
        for (const b of this.htmlRatingButtons) b.classList.toggle("selected", Number(b.dataset.value) === value);
        document.getElementById("rating_saved").textContent = value ? "Saved. Thanks, this helps tune the levels." : " ";
    }

    _pickNote() {
        return this.botPickNote && this.controller.gameHistory.length <= 3 ? " · " + this.botPickNote : "";
    }

    // During the first two games, how to move (first-visitor review: a stranger didn't know fences were placed by tapping
    // the lines). Hidden on the bot's turn so the line doesn't jump.
    showFirstHint(canFence) {
        this.firstHintCanFence = canFence;
        const hint = document.getElementById("first_hint");
        // Labs: the hint goes away once you have made a move (Astra UI review, 2026-12-11).
        const moved = this.labs && (this.controller.gameHistory?.length ?? 1) - 1 >= (this.humanFirst === false ? 2 : 1);
        const show = !this.seatList && !moved && canFence !== null && (this.gamesStarted ?? 99) <= 2 && this.controller.gameHistory?.length < 20;
        hint.textContent = !show ? "" : (this.pointerType === "touch" || !this.isHoverPossible ? "Tap" : "Click")
            + " your pawn to see where it can go" + (canFence ? ", or the line between two squares to place a fence." : ".")
            + (this.instantMove || !canFence ? "" : " A fence waits for Confirm, or a second tap.")
            // What the bubble by your name means (fresh-visitor test, 2026-12-05: nothing said what the % was).
            + (this.isLocalGame() ? "" : this.labs ? " The % by each name is that player's chance to win, as the bot sees it."
                : " The bubble by your name is your chance to win, as the bot sees it, and your lead in the race.");
        if (show && this.controller.canChangeBot() && window.innerHeight <= 760 && window.innerWidth < 600) {
            hint.textContent = "Tap your pawn to move" + (canFence ? " or a gap to place a fence" : "") +
                ". The bubble shows your lead and win chance.";
        }
        hint.hidden = !show;
    }

    printMessage(message) {
        let textNode;
        for (let i = 0; i < this.htmlMessageBox.childNodes.length; i++) {
            if (this.htmlMessageBox.childNodes[i].nodeType === Node.TEXT_NODE) {
                textNode = this.htmlMessageBox.childNodes[i];
                break;
            }
        }
        textNode.nodeValue = message;
    }

    printImpossibleWallMessage() {
        View.printNote("There must remain at least one path to the goal for each pawn.");
    }

    // A short note over the board that fades by itself.
    static printNote(text, id = "note_message_box") {
        View.removePreviousFadeInoutBox();
        const box = document.createElement("div");
        box.classList.add("fade_box", "inout");
        box.id = id;
        box.textContent = text;
        document.getElementById("board_table_container").appendChild(box);
    }

    // The analysis board takes moves played on the board for its own side lines (his ask, 2026-12-04: lichess-style
    // "explore my own variations"); otherwise a move goes to the game.
    submitMove(move) {
        if (this.moveHandler) this.moveHandler(move);
        else this.controller.doMove(move);
    }

    renderBoard() {
        // A new board state means nothing is waiting for Confirm.
        View.cancelWallShadows();
        this.button.confirm.disabled = true;
        this.button.cancel.disabled = true;
        this._removePreviousRender();
        this.renderPlayers();
        this._renderNumberOfLeftWalls();
        this._renderPawnPositions(this.game);
        if (this.game) this._renderWalls();
    }

    render() {
        this.renderRail();
        this.renderBoard();
        this._renderWinChance();
        if (this.game.winner !== null || this.game.draw) {
            this.showFirstHint(null);
            const humanWon = this.game.winner?.isHumanPlayer;
            this.printMessage(this.isLocalGame() ? View.localResult(this.game)
                : this.controller.resigned ? "You resigned" : this.controller.botResigned ? this.gameLevel + " AI resigned"
                    : humanWon ? "You win!" : this.gameLevel + " AI wins");
            // Open the result card once per finish (not again after "See the board").
            if (this.resultShownAt !== this.controller.gameHistory.length) {
                this.resultShownAt = this.controller.gameHistory.length;
                this.showResult(humanWon);
            }
        } else {
            this.resultShownAt = null;
            this.htmlResultBox.classList.add("hidden");
            const online = this.controller.online?.s ? this.controller.online : null;
            if (online && !online.canMove()) {
                this.showFirstHint(null);
            } else if (this.game.pawnOfTurn.isHumanPlayer) {
                this.resetProgressBar();  // a bot that stopped early left a stray stub of it (fresh-visitor test, 2026-12-05)
                this.pickPawn(false);
                const canStep = this._renderValidNextPawnPositions();
                const canFence = this._renderValidNextWalls();
                const extra = this.game.extraMoves?.[this.game.pawnIndexOfTurn];
                this.showFirstHint(canFence);
                const local = this.isLocalGame(), name = local && View.pawnName(this.game.type, this.game.pawnIndexOfTurn);
                const turn = local ? name + " to move" : "Your turn";
                this.printMessage((!canStep && !canFence ? (local ? name + " has no legal move" : "You have no legal move")
                    : extra ? turn + ", " + extra + (extra === 1 ? " extra move" : " extra moves") + " after this" : turn)
                    + (local ? "" : this._pickNote()));
            } else {
                this.showFirstHint(null);
                this.printMessage(this.game.fourBots ? View.seatName(this.game, this.game.pawnIndexOfTurn) + " is thinking"
                    : this.gameLevel + " AI is thinking" + this._pickNote());
            }

            if (this.aiDevelopMode) {
                this.button.aiDo.disabled = false;
            }
        }
        
        if (this.controller.online?.s) this.printMessage(this.controller.online.message());

        // The bot's offer to give up sits above the game buttons until you answer it (undo or redo clear it).
        const offer = this.controller.giveUp === "offered" && this.game.winner === null;
        this.giveUpOffer.hidden = !offer;
        if (offer) document.getElementById("give_up_text").textContent = this.gameLevel + " AI gives up";

        // A resigned game is over for good: no undo, redo or second resign.
        const resigned = this.gameClosed();
        if (this.button.bot) {
            this.button.bot.hidden = !this.controller.canChangeBot();
            if (this.button.bot.hidden) this.botPicker.hidden = true;
        }
        this.button.resign.disabled = resigned || this.game.winner !== null || this.game.draw || this.aiDevelopMode;
        const label = this.controller.canAbort() ? "Abort" : "Resign";
        if (this.button.resign.dataset.label !== label) {
            this.disarmResign();
            this.button.resign.dataset.label = this.button.resign.textContent = label;
            this.button.resign.title = label === "Abort" ? (this.isLocalGame() ? "End this game with no result"
                : "Drop this game with no result (until you've made 3 moves)") : "Give up this game";
        }
        if (this.controller.canUndo() && !resigned) {
            this.button.undo.disabled = false;
        } else {
            this.button.undo.disabled = true;
        }
        
        if (this.controller.gameHistoryTrashCan.length > 0 && !resigned) {
            this.button.redo.disabled = false;
        } else {
            this.button.redo.disabled = true;
        }
    }

    _removePreviousRender() {
        for (let i = 0; i < this.htmlBoardTable.rows.length; i++) {
            for (let j = 0; j < this.htmlBoardTable.rows[0].cells.length; j++) {
                let element = this.htmlBoardTable.rows[i].cells[j];
                element.removeAttribute("onmouseenter");
                element.removeAttribute("onmouseleave");
                element.onclick = null;
                element.classList.remove("pawn_move");
            }
        }
        // remove pawn shadows which are for previous board
        let previousPawnShadows = document.getElementsByClassName("pawn shadow");
        while(previousPawnShadows.length !== 0) {
            previousPawnShadows[0].remove();
        }
    }

    // Keep showing the latest estimate while the bot thinks.
    _renderWinChance() {
        const el = document.getElementById("win_chance");
        const team = this.game.fourBots?.seats;
        if (this.isLocalGame()) {
            document.getElementById("bot_chance").textContent = document.getElementById("turn_race").textContent = "";
            this.fourOdds.hidden = !this.seatList || !team;
            el.classList.toggle("hidden", !team);
            if (this.speedWorker) this.speedWorker.terminate();
            this.speedWorker = null;
            if (this.leadWork) this.leadWork.worker.terminate();
            this.leadWork = null;
            if (team) {
                const chances = this.controller.chances ?? [];
                const latest = chances.slice(0, this.controller.gameHistory.length).findLast(value => typeof value === "number");
                const estimate = latest === undefined && !this.game.winner ? FourBot.estimate(this.game) : null;
                const chance = this.game.winner ? Number(team.includes(this.game.winner.index))
                    : latest ?? team.reduce((sum, seat) => sum + estimate[seat], 0);
                const bots = Math.max(0, Math.min(100, Math.round(chance * 100)));
                el.textContent = "Bots " + bots + "%";
                el.title = "Estimated chance a bot finishes first";
                if (this.seatList) {
                    const players = 100 - bots;
                    document.getElementById("players_chance").textContent = "Players " + players + "%";
                    this.fourOdds.style.setProperty("--player-chance", players + "%");
                }
            }
            return;
        }
        let chance = this.game.winner === null ? null : Number(this.game.winner.isHumanPlayer);
        const chances = this.controller.chances || [];
        for (let k = Math.min(this.controller.gameHistory.length, chances.length) - 1; k >= 0 && chance === null; k--) {
            if (typeof chances[k] === "number") chance = chances[k];
        }
        el.classList.remove("hidden");
        // Short enough for one line beside his name (his screenshot, 2026-12-04: it wrapped to three); the title says it
        // in full.
        const lead = this._lead(chance), race = View.raceLead(this.game);
        const short = lead || (race === null ? "" : QAnalysis.leadWords(race, chance));
        const percent = chance === null ? "…" : Math.round(chance * 100) + "%";
        el.textContent = chance === null ? short : short ? short + " · " + percent : percent + " to win";
        // Labs: each player is one plain row. The % keeps its own slot beside the name (the bot's row shows the other
        // side), and the race lead moves up beside "Your turn" (Astra UI review, 2026-12-11).
        const bot = document.getElementById("bot_chance"), race_el = document.getElementById("turn_race");
        const rowMode = this.labs && !this.analysis?.positions && !this.tactics?.opened;
        bot.textContent = rowMode ? (chance === null ? "…" : (100 - Math.round(chance * 100)) + "%") : "";
        race_el.textContent = rowMode && short && this.game.winner === null ? " · " + short : "";
        if (rowMode) el.textContent = percent;
        el.title = (lead ? "Lead with fences counted: " + lead : race === null ? ""
            : "Race if both just walk: " + View.raceLabel(this.game).replace("Race: ", "")) +
            (chance === null ? "" : " · the bot's estimate of your chance to win: " + percent);
    }

    // The lead in moves with fences counted (QAnalysis.lead), worked out while it is his turn so it never slows the
    // bot. Until it arrives, or on the bot's turn, the line shows the plain race count.
    _lead(chance) {
        const rec = this.controller.recorder?.rec, history = this.controller.gameHistory;
        if (!rec || this.game.winner !== null || typeof Worker === "undefined") return "";
        const moves = rec.moves.slice(0, history.length - 1);
        const key = moves.length + ":" + JSON.stringify(moves.at(-1)?.move ?? null);
        const done = this.leadCache?.key === key ? this.leadCache.result : null;
        if (done) {
            return QAnalysis.leadWords(View.switchedSides(this.game) ? -done.lead : done.lead, chance);
        }
        if (this.game.pawnOfTurn.isHumanPlayer && this.leadWork?.key !== key) {
            if (this.leadWork) this.leadWork.worker.terminate();
            try {
                const worker = new Worker("js/analysis-worker.js"), work = this.leadWork = {key, worker};
                worker.onmessage = ({data}) => {
                    if (this.leadWork !== work) return;
                    this.leadWork = null;
                    if (data.result) this.leadCache = {key, result: data.result};
                    this._renderWinChance();
                };
                worker.onerror = () => { if (this.leadWork === work) this.leadWork = null; };
                worker.postMessage({humanFirst: rec.humanFirst, fences: rec.fences, map: rec.map,
                    headStart: rec.headStart, moves, lead: true});
            } catch (e) {
                this.leadWork = null;
            }
        }
        return "";
    }

    _renderNumberOfLeftWalls() {
        for (const [i, wallNum] of this.htmlWallNum.entries()) {
            const left = this.game ? this.game.board.pawns[i].numberOfLeftWalls : 10;
            // The game's first position (Analysis has its own) says whether this side started unlimited.
            const first = this.tactics?.opened ? null : (this.analysis?.positions ?? this.controller.gameHistory)?.[0];
            View.renderFenceCount(wallNum, left, first?.board.pawns[i]?.numberOfLeftWalls ?? left, this.seatList);
        }
    }

    _renderPawnPositions(game) {
        this.htmlPawns.forEach((pawn, index) => {
            const player = game?.board.pawns[index];
            pawn.classList.toggle("hidden", !player);
            if (!player) return;
            pawn.classList.remove("pawn0", "pawn1", "pawn2", "pawn3");
            pawn.classList.add("pawn" + View.pawnColor(game, index));
            const {row, col} = player.position;
            this.htmlBoardTable.rows[row * 2].cells[col * 2].appendChild(pawn);
        });
    }

    pawnPicked() { return this.htmlBoardTable.classList.contains("pawn_picked"); }

    pickPawn(on) { this.htmlBoardTable.classList.toggle("pawn_picked", on); }

    // Your pawn while it's your move in a live game, else null.
    livePawn() {
        const game = this.game;
        if (!game || game.winner !== null || game.draw || this.analysis?.positions ||
            (!this.tactics?.accepting && !game.pawnOfTurn.isHumanPlayer)) return null;
        const pawn = this.htmlPawns[game.pawnIndexOfTurn];
        return this.htmlBoardTable.contains(pawn) && this.htmlBoardTable.querySelector("td.pawn_move") ? pawn : null;
    }

    // Pressing your pawn picks it, and a drag carries it. A press anywhere but a lit square puts a picked pawn down,
    // and that press does nothing else, so a fence never starts while the pawn is picked.
    livePawnDown(e) {
        this.skipClick = false;
        const pawn = this.livePawn();
        if (!pawn || e.button > 0) return;
        const cell = e.target.closest("td");
        if (cell?.contains(pawn)) {
            e.preventDefault();
            this.pawnDrag = {pawn, x: e.clientX, y: e.clientY, moved: false, wasPicked: this.pawnPicked()};
            View.cancelWallShadows();
            this.button.confirm.disabled = true;
            this.button.cancel.disabled = true;
            this.pickPawn(true);
            // This tap is the pawn's. A phone can hand its click to the fence line beside the pawn (his report, 2026-12-07).
            this.skipClick = e.pointerType === "touch";
        } else if (this.pawnPicked() && !cell?.classList.contains("pawn_move")) {
            this.pickPawn(false);
            this.skipClick = true;
        }
    }

    livePawnMove(e) {
        const drag = this.pawnDrag;
        if (!drag) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 8) return;  // the carousel's threshold: a shaky tap is still a tap
        drag.moved = true;
        drag.pawn.classList.add("dragging");
        const direction = this.htmlBoardTable.classList.contains("flipped") ? -1 : 1;
        drag.pawn.style.transform = `translate(${direction * dx}px, ${direction * dy}px)`;
    }

    // A drop on a lit square moves there. A drop anywhere else snaps back and leaves the pawn picked. A plain click on
    // a picked pawn puts it down.
    livePawnUp(e) {
        const drag = this.pawnDrag;
        if (!drag) return;
        this.pawnDrag = null;
        drag.pawn.classList.remove("dragging");
        drag.pawn.style.transform = "";
        if (!e) return;
        const cell = drag.moved ? document.elementFromPoint(e.clientX, e.clientY)?.closest("td.pawn_move") : null;
        if (cell && this.htmlBoardTable.contains(cell)) {
            this.pickPawn(false);
            this.submitMove([[cell.parentElement.rowIndex / 2, cell.cellIndex / 2], null, null]);
        } else if (!drag.moved && drag.wasPicked) this.pickPawn(false);
    }

    _renderValidNextPawnPositions() {
        // A lit square moves the picked pawn there at once, with a mouse or a finger: picking the pawn first is the
        // safety step, so a step needs no Confirm (his ask, 2026-12-05). Unpicked, the squares do nothing.
        const click = e => {
            if (!this.pawnPicked()) return;
            const cell = e.currentTarget;
            this.pickPawn(false);
            this.submitMove([[cell.parentElement.rowIndex / 2, cell.cellIndex / 2], null, null]);
        };
        const game = this.game, valid = game.validNextPositions;
        let canStep = false;
        for (let r = 0; r < game.size; r++) for (let c = 0; c < game.width; c++) {
            if (!valid[r][c]) continue;
            const cell = this.htmlBoardTable.rows[r * 2].cells[c * 2];
            const shadow = document.createElement("div");
            shadow.className = "pawn pawn" + View.pawnColor(game, game.pawnIndexOfTurn) + " shadow";
            cell.appendChild(shadow);
            cell.classList.add("pawn_move");
            cell.onclick = click;
            canStep = true;
        }
        return canStep;
    }

    _renderWalls() {
        const permanent = new Set(this.game.mapFences.map(f => f.join(",")));
        for (const [t, walls] of [["h", this.game.board.walls.horizontal], ["v", this.game.board.walls.vertical]]) {
            for (let r = 0; r < walls.length; r++) for (let c = 0; c < walls[r].length; c++) {
                if (walls[r][c] && !View.wallCell(this.htmlBoardTable, t, r, c).hasChildNodes()) {
                    View.addWall(this.htmlBoardTable, t, r, c, permanent.has([t, r, c].join(",")));
                }
            }
        }
    }

    // The grooves are 9 px on a phone, too thin for a finger (first-visitor reviews, 2026-12-05). On a touch screen, a tap
    // anywhere that isn't a move goes to the fence line nearest the finger, horizontal or vertical by whichever line is
    // closer, centred where the finger is. If that fence can't go there, the tap tries the other fence covering the same
    // spot, and if neither can, it says why instead of doing nothing.
    snapToGroove(e) {
        if (this.pointerType !== "touch" || !e.isTrusted || !this.game || this.game.winner !== null || this.game.draw) return;
        if (this.tactics?.opened && !this.tactics.accepting) return;
        const table = this.htmlBoardTable, cell = e.target.closest?.("td");
        if (!cell || !table.contains(cell)) return;
        const ri = cell.parentElement.rowIndex, ci = cell.cellIndex;
        if (ri % 2 === 0 && ci % 2 === 0 && cell.onclick && this.pawnPicked()) return;  // a move: the square's own tap
        if (this.skipClick) { e.stopPropagation(); return; }  // the press put the picked pawn down
        if (cell.querySelector("div.pawn:not(.shadow)")) return;  // a tap on a pawn picks it; it never snaps to a fence
        if (!this.moveHandler && !this.game.pawnOfTurn.isHumanPlayer) return;
        const {size, width} = this.game;
        if (size < 2 || width < 2) return;
        // Where the lines between squares are on screen.
        const mid = el => { const r = el.getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; };
        const xs = Array.from({length: width - 1}, (_, k) => mid(table.rows[0].cells[2 * k + 1])[0]);
        const ys = Array.from({length: size - 1}, (_, k) => mid(table.rows[2 * k + 1].cells[0])[1]);
        const nearest = (lines, v) => lines.reduce((best, line, k) => Math.abs(v - line) < Math.abs(v - lines[best]) ? k : best, 0);
        const col = nearest(xs, e.clientX), row = nearest(ys, e.clientY);
        const across = Math.abs(e.clientY - ys[row]), along = Math.abs(e.clientX - xs[col]);
        const direction = table.classList.contains("flipped") ? -1 : 1;
        // A horizontal fence lies on line `row`, centred on line `col`; the other choice slides it one square toward the finger.
        const tries = across <= along
            ? [col, col + (e.clientX < xs[col] ? -direction : direction)].filter(j => j >= 0 && j < width - 1).map(j => ["h", row, j])
            : [row, row + (e.clientY < ys[row] ? -direction : direction)].filter(i => i >= 0 && i < size - 1).map(i => ["v", i, col]);
        // Only the very middle of a square is left alone, so a tap on a pawn still does nothing.
        const pitch = table.rows[0].cells[0].getBoundingClientRect().width + table.rows[0].cells[1].getBoundingClientRect().width;
        if (Math.min(across, along) > 0.43 * pitch) return;
        e.stopPropagation();
        for (const [t, i, j] of tries) {
            const slot = View.wallCell(table, t, i, j);
            if (slot?.onclick) {
                slot.click();
                return;
            }
        }
        const [t, i, j] = tries[0], pawn = this.game.pawnOfTurn;
        View.printNote(pawn.numberOfLeftWalls <= 0 ? "You have no fences left."
            : this.game.validNextWalls[t === "h" ? "horizontal" : "vertical"][i][j] !== true ? "Fences can't overlap or cross."
            : "That fence would leave a pawn no way to its goal.");
    }

    _renderValidNextWalls() {
        if (this.game.pawnOfTurn.numberOfLeftWalls <= 0) {
            return false;
        }
        // Decided at each click: a mouse places the fence at once, a finger tap previews it for Confirm.
        const onclickNextHorizontalWall = function(e) {
            if (this.skipClick) return;  // the press put the picked pawn down; no fence this time
            const x = e.currentTarget;
            if (this.instantMove) {
                View.horizontalWallShadow(x, false);
                this.submitMove([null, [(x.parentElement.rowIndex - 1) / 2, x.cellIndex / 2], null]);
                return;
            }
            if (x.querySelector(".shadow")) {  // the previewed fence, tapped again
                this.button.confirm.click();
                return;
            }
            this.pickPawn(false);  // a move's dots or a fence, never both
            View.cancelPawnClick();
            View.cancelWallShadows();
            View.horizontalWallShadow(x, true);
            this.button.confirm.disabled = false;
            this.button.cancel.disabled = false;
        };
        const onclickNextVerticalWall = function(e) {
            if (this.skipClick) return;
            const x = e.currentTarget;
            if (this.instantMove) {
                View.verticalWallShadow(x, false);
                this.submitMove([null, null, [x.parentElement.rowIndex / 2, (x.cellIndex - 1) / 2]]);
                return;
            }
            if (x.querySelector(".shadow")) {  // the previewed fence, tapped again
                this.button.confirm.click();
                return;
            }
            this.pickPawn(false);
            View.cancelPawnClick();
            View.cancelWallShadows();
            View.verticalWallShadow(x, true);
            this.button.confirm.disabled = false;
            this.button.cancel.disabled = false;
        };
        // Only fences that leave every pawn a way to its goal can be picked (his ask, 2026-12-01), so an
        // impossible fence shows no shadow and cannot be selected.
        const game = this.game;
        const legal = game.legalFenceTargets;
        let canFence = false;
        for (let i = 0; i < game.size - 1; i++) {
            for (let j = 0; j < game.width - 1; j++) {
                if (legal?.horizontal[i][j] ?? (game.validNextWalls.horizontal[i][j] &&
                    game.testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(i, j))) {
                    let element = View.wallCell(this.htmlBoardTable, "h", i, j);
                    if (this.isHoverPossible) {
                        element.setAttribute("onmouseenter", "controller.view.instantMove && View.horizontalWallShadow(this, true)");
                        element.setAttribute("onmouseleave", "controller.view.instantMove && View.horizontalWallShadow(this, false)");
                    }                    
                    element.onclick = onclickNextHorizontalWall.bind(this);
                    canFence = true;
                }
                if (legal?.vertical[i][j] ?? (game.validNextWalls.vertical[i][j] &&
                    game.testIfExistPathsToGoalLinesAfterPlaceVerticalWall(i, j))) {
                    let element = View.wallCell(this.htmlBoardTable, "v", i, j);
                    if (this.isHoverPossible) {
                        element.setAttribute("onmouseenter", "controller.view.instantMove && View.verticalWallShadow(this, true)");
                        element.setAttribute("onmouseleave", "controller.view.instantMove && View.verticalWallShadow(this, false)");
                    }
                    element.onclick = onclickNextVerticalWall.bind(this);
                    canFence = true;
                }
            }
        }
        return canFence;
    }

    // this is for debug or test
    render2DArrayToBoard(arr2D) {
        // remove texts printed before
        for (let i = 0; i < arr2D.length; i++) {
            for (let j = 0; j < arr2D[0].length; j++) {
                const cell = this.htmlBoardTable.rows[2*i].cells[2*j];
                if (cell.firstChild !== null && cell.firstChild.nodeType === Node.TEXT_NODE) {
                    cell.firstChild.remove();
                };
            }
        }

        if (arr2D.length === this.game.size && arr2D[0].length === this.game.width) {
            for (let i = 0; i < arr2D.length; i++) {
                for (let j = 0; j < arr2D[0].length; j++) {
                    const textNode = document.createTextNode(arr2D[i][j])
                    const cell = this.htmlBoardTable.rows[2*i].cells[2*j];
                    cell.insertBefore(textNode, cell.firstChild);
                }
            }
        }
    }

    resetProgressBar() {
        clearInterval(this.progressBarIntervalId);
        this.progressBarIntervalId = null;
        document.getElementById("progress_bar").style.width = "0%";
    }

    adjustProgressBar(percentage) {
        percentage = Math.round(percentage);
        const htmlProgressBar = document.getElementById("progress_bar");
        if (this.progressBarIntervalId !== null) {
            clearInterval(this.progressBarIntervalId);
            this.progressBarIntervalId = null;
        }
        let width = parseInt(htmlProgressBar.style.width, 10);
        if (width > percentage) {
            width = 0;
            htmlProgressBar.style.width = width + '%';
        }
        const frame = function() {
            if (width >= percentage) {
                clearInterval(this.progressBarIntervalId);
                this.progressBarIntervalId = null;
                if (percentage >= 100) {
                    width = 0;
                    htmlProgressBar.style.width = width + '%';
                }
            } else {
                width++;
                htmlProgressBar.style.width = width + '%'; 
            }
        }
        if (percentage >= 100) {
            this.progressBarIntervalId = setInterval(frame.bind(this), 1);
        } else {
            this.progressBarIntervalId = setInterval(frame.bind(this), 10);
        }
    }

    enableUndoRedoButtonIfNecessary() {
        if (this.gameClosed() || this.gameCompetitive) return;
        const gameHistory = this.controller.gameHistory;
        if (gameHistory !== null && this.controller.canUndo()) {
            this.button.undo.disabled = false;
        }

        const gameHistoryTrashCan = this.controller.gameHistoryTrashCan;
        if (gameHistoryTrashCan !== null && gameHistoryTrashCan.length > 0) {
            this.button.redo.disabled = false;
        }
    }

    static horizontalWallShadow(x, turnOn) {
        if (turnOn === true) {
            const _horizontalWallShadow = document.createElement("div");
            _horizontalWallShadow.classList.add("horizontal_wall");
            _horizontalWallShadow.classList.add("shadow");
            x.appendChild(_horizontalWallShadow);
        } else {
            while (x.firstChild) {
                x.removeChild(x.firstChild);
            }  
        }
    }
    
    static verticalWallShadow(x, turnOn) {
        if (turnOn === true) {
            const _verticalWallShadow = document.createElement("div");
            _verticalWallShadow.classList.add("vertical_wall");
            _verticalWallShadow.classList.add("shadow");
            x.appendChild(_verticalWallShadow);
        } else {
            while (x.firstChild) {
                x.removeChild(x.firstChild);
            }
        }
   
    }

    static cancelWallShadows() {
        let previousWallShadows = document.getElementsByClassName("horizontal_wall shadow");
        while(previousWallShadows.length !== 0) {
            previousWallShadows[0].remove();
        }
        previousWallShadows = document.getElementsByClassName("vertical_wall shadow");
        while(previousWallShadows.length !== 0) {
            previousWallShadows[0].remove();
        }
    }
    
    static cancelPawnClick() {
        let pawnShadows = document.getElementsByClassName("pawn shadow");
        for (let i = 0; i < pawnShadows.length; i++) {
            pawnShadows[i].classList.remove("clicked");
            pawnShadows[i].classList.remove("hidden");
        }
    }

    static removePreviousFadeInoutBox() {
        let previousBoxes;
        if (previousBoxes = document.getElementsByClassName("fade_box inout")) {
            while(previousBoxes.length !== 0) {
                previousBoxes[0].remove();
            }
        }
    }

    static buildBoard(board, size, width = size) {
        if (Number(board.dataset.size) === size && Number(board.dataset.width) === width) return;
        board.dataset.size = size;
        board.dataset.width = width;
        const frame = board.id === "board_table" ? board.parentElement : board;
        // The page gets the board's shape too, so the engine lines under the board can match its width.
        for (const el of board.id === "board_table" ? [frame, frame.closest(".app")] : [frame]) {
            el.style.setProperty("--board-rows", size);
            el.style.setProperty("--board-cols", width);
        }
        frame.classList.toggle("rectangular", size !== width);
        const grid = document.createElement("tbody");
        const lastRow = (size - 1) * 2, lastCol = (width - 1) * 2;
        for (let r = 0; r <= lastRow; r++) {
            const row = grid.insertRow();
            row.className = r % 2 ? "between_rows" : "row";
            for (let c = 0; c <= lastCol; c++) {
                const cell = row.insertCell();
                cell.className = c % 2 ? "between_cols" : "col";
                if (r < lastRow && c < lastCol && r % 2 !== c % 2) cell.classList.add("wall_slot");
            }
        }
        board.replaceChildren(grid);
    }

    static markSquares(board, barriers, goals) {
        for (const cell of board.querySelectorAll(".barrier, .goal_bottom, .goal_top")) {
            cell.classList.remove("barrier", "goal_bottom", "goal_top");
        }
        for (const [kind, squares] of [["barrier", barriers], ["goal_bottom", goals.bottom], ["goal_top", goals.top]]) {
            for (const [r, c] of squares) board.rows[r * 2].cells[c * 2].classList.add(kind);
        }
    }

    static wallCell(board, t, r, c) {
        return board.rows[r * 2 + (t === "h" ? 1 : 0)].cells[c * 2 + (t === "v" ? 1 : 0)];
    }

    static addWall(board, t, r, c, permanent) {
        const wall = document.createElement("div");
        wall.className = t === "h" ? "horizontal_wall" : "vertical_wall";
        wall.classList.toggle("map_fence", permanent);
        View.wallCell(board, t, r, c).appendChild(wall);
    }
}

// Fence counts the new-game card steps through: 0-20, then unlimited (100, shown as ∞). Typing reaches 0-99.
// About > Versions shows this many before "Older versions".
View.RECENT_VERSIONS = 4;
View.UNLIMITED_FENCES = 100;
// The side pick looks again, longer, at setups within this much of the best one's chance (botPicksSide).
View.SIDE_PICK_CLOSE = 0.05;
View.MAX_TYPED_FENCES = 99;
View.FENCE_STEPS = [...Array(21).keys(), View.UNLIMITED_FENCES];
