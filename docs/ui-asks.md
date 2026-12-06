# UI asks

Every open UI ask, one line each: his words (short), status, next step. Newest day first. Kept by the UI thread so
it's easy to pick back up from a phone. Status is one of: open, building, waiting on his pick, shipped vX.

## How he wants the UI (his principles, 2026-12-04/05)

- **Easy first, then uncluttered:** "as long as the user is able to do the things he wants easily, the secondary goal
  is to minimize clutter". Never hide something a player uses often just to empty a screen.
- **Minimal wins:** "the worst way to design a ui is to have it feel overengineered".
- **Effort by page value:** the board and New game first, then the map editor, then Theme, then About.
- **Design questions get 2-3 versions** on a comparison page with Pick buttons, unless he says move fast.
- **No duplicate controls.** **Never hide the bot's win %** by default (his bug-catching tool).

## 2026-12-05

| Ask (his words, short) | Status | Next step |
|---|---|---|
| "can you make it easy to change your name like possibly by just clicking on it?" | shipped v1.0.5 (tap your name in the bottom strip to edit it in place; same name as ?from= and About > Settings; Enter or leaving saves, Esc cancels, empty goes back to "You"; a shared game's sender isn't editable; dotted underline on hover on a computer) | none |
| Shared game (#g= link) said "You" for the sender's side (found opening Kevin's games, 12/5) | shipped v1.0.4 (the strip shows the sender's name, or "Player" when the link has none; back to "You" when Analysis closes) | none |
| Welcome card one word wide on his iPhone's New game page (screenshot, 12/5) | shipped v1.0.3 (on a phone the card is centered on the screen at its own width, over a light dim) | none |
| Review of 0.17.118 to 1.0.1 UI changes (Sol, read-only) | shipped v1.0.2 (6 of 6 findings fixed: stale rail drag, rail arrows leaking to the pager and Analysis, editor over Analysis lit nothing, swipe touch-action, desktop panel scroll reset, observer narrowed to the page elements) | none |
| Remove the page scrollbar on More > How to play on a computer ("remove this scroll bar") | shipped v1.0.1 (tighter rule rows and 64px pictures, fits windows 707px and taller; shorter windows scroll the panel with no bar) | none |
| Make the rail's selected box a slider ("can you make this a slider?") | shipped v0.17.119 (sliding box on the side rail and bottom bar; tap, drag to open each place as you pass, arrow keys; same look) | none |
| How to play on 2 pages with a "1 2" control ("this runs off the page") | shipped v0.17.118 (rules on page 1, tap/fence-preview text and extras on page 2; swipe and arrow keys) | none |
| Bottom bar pinned on every page (iPhone Safari, "isn't in the same location across different pages") | shipped v0.17.118 (scroll to top on each page/tab switch, re-place after the keyboard closes; checked at 375x812 in Chromium, not on a real iPhone) | his check on the iPhone |
| Switch chips and slider knobs match the accent ("rn it's always white") | shipped v0.17.117 (custom slider drawing, since iPhone Safari ignores accent-color) | his approval for 1.0.0 |
| Amber darker, more muted ("i don't like the amber/maple combo") | shipped v0.17.117 (copper #c27a45; burnt orange #cc7a3d and muted amber #c98a4b sent as options) | his pick of the shade |
| Rename About to More | shipped v0.17.117 (heading, rail, bottom bar with a dots icon, welcome note; inner tabs unchanged) | none |
| Night sky light goal vs the ivory pawn (1.14 < 1.2) | shipped v0.17.116 (Night's light goal #c3d9ee: ivory 1.22, navy 1.30) | none |
| Fences "Same" box, ticked by default; W group moves left when Square/Same is unticked | shipped v0.17.115 | none |
| Pawn selection like lichess/chess.com: dots only after picking, click-click, drag with snap-back | shipped v0.17.114 (touch steps skip Confirm; fences keep the preview) | none |
| Design-first Map Editor: 2 versions + Pick page; board biggest, tools/size/Undo/check/Play/Save always in reach, settings one tap away, my-maps switcher | shipped v0.17.113 (version 1 live, ?editor=2 for version 2; Pick page sent) | his picks on the Pick page |
| Public maps: his 7 in his order, fit one screen, "In My maps" under the name with no dot | shipped v0.17.111 | an edited featured map shows twice (docs/known-limits.md) |
| Maps list: say Public somewhere small, names aligned | shipped v0.17.111 (Public/Private under the name, tap flips it) | none |
| Accent color customizable ("it just feels a bit off") | shipped v0.17.111 (Walnut now honey; before/after shots sent) | his call on honey vs amber |
| Let the player set their name | shipped v0.17.111 (About > Settings, shown in games) | none |
| Goal colors stand out (coordinator's fix) | shipped v0.17.110 | check Night sky vs the ivory pawn (1.14) |
| How to play: drop the losing version after his pick | shipped v0.17.109 | none |
| Unexplained controls: Casual/Competitive, Head start, Fences, Zen, Abort→Resign (fresh-visitor test 6) | shipped v0.17.108 (How to play lines plus hover notes; nothing added to the screens; Challenge stays a surprise) | none |
| Games list shows a bare code like "r5f1" (fresh-visitor test 7) | shipped v0.17.108 ("Game r5f1") | the mid-session resize tap is in docs/known-limits.md |
| Status chip jargon: say what the % and the lead mean (fresh-visitor test 3) | shipped v0.17.107 (explained in the first-games hint; the chip stays one line) | none |
| End screen: New game first, rating optional and smaller, explain Analyze (fresh-visitor test 4) | shipped v0.17.107 | none |
| Board shifted right after About > Games > Play (fresh-visitor test 5) | not reproduced at 375 px | logged in docs/known-limits.md |
| Stray orange dash left of the hint (fresh-visitor test 7) | shipped v0.17.107 (thinking bar reset on your turn) | none |
| Phone: fence taps fail silently, near misses miss, wrong direction near crossings (fresh-visitor test 1) | shipped v0.17.106 | none |
| Phone: Confirm far below the board; tap the preview again to confirm (fresh-visitor test 2) | shipped v0.17.106 | none |
| Maps page: one "Map Editor" button in Custom, a tap on the shown map, a Maps side-bar item, Create card opens it ready to draw | shipped v0.17.105 | none |
| Public / Private switch near Save, with a line under it ("yes, but make it easy to toggle in the editor") | shipped v0.17.105 | none |
| Update banner: Later brings back the hidden cards; wording fixed | shipped v0.17.105 | none |
| First visit on Novice, plus the "games are saved" note ("novice for new players, and add the note") | shipped v0.17.105 | none |
| Code review: #map= imports private and never over a game; blank screen on a bad save; public list retries; publish sends all maps flagged private, nothing with sharing off | shipped v0.17.105 | fence tap targets go with the phone fence fixes |
| Link previews: og and Twitter card tags, 1200x630 image of classic 9x9 in Walnut | shipped v0.17.104 | none |
| Fine-tune rows: "the only thing that needs changing is the drag feature" | shipped v0.17.103 (same look; drag picks as it goes, skips crossed-out; about 6 ms a pick) | none |
| Side nav: "pressing up/down should go up to theme/play, or down" | shipped v0.17.103 (stops at the ends, skips Zen) | none |
| Map fix B1: empty My maps shows "Create a map", no Corner run; start buttons wait | shipped v0.17.102 | none |
| Map fix B2: growing the board leaves the start pawns behind | shipped v0.17.102 (edge and centre pawns follow) | none |
| Map fix B3: delete confirm resets too fast; link half behind the bottom bar | shipped v0.17.102 (8 s countdown, real button) | none |
| Map fix B4: no "Saved" note | shipped v0.17.102 | none |
| Map fix B5: White/Black below the fold, mixed up with Challenge | shipped v0.17.101 ("Play as White/Black"; on a 375x812 phone they show without scrolling) | none |
| Map fix B6: a goal tap on a goal removes it with no hint | shipped v0.17.101 (editor hint line per tool) | none |
| How to play page, 2 versions (own About tab, or a card deck on About) | shipped v0.17.101 with the tab version; he picked the tab (Pick page, 12/5 6:52 PM); deck removed in v0.17.109 | none |
| Changelog: "can you put a time associated with each update?" | shipped v0.17.100 | none |
| About tabs: "this slider should be like the others" | shipped v0.17.99 | none |
| Challenge card turns into "Accept the challenge" in place; "I decline" under it; double click plays | shipped v0.17.98 | none |
| Hover glitch: Size/Fences/Head start values "move left quickly, but then shift back" | shipped v0.17.98 | none |
| Dots: "if i click 2 away, it should go 2 right", "all the other dots should move left/right" | shipped v0.17.97 | none |
| Dots move "at the same time as the map sliding" | shipped v0.17.97 | none |
| Theme order "Walnut, Maple, Card table, Night, Paper", "Walnut to be default for a new player" | shipped v0.17.96 | none |
| "there shouldn't be any lag when changing the theme" | shipped v0.17.95-96 (3,346 ms to ~5 ms) | none |
| Theme: "there's lag if you click through these quickly" | shipped v0.17.95 | none |
| First visit: "this should be the classic setting when a new player first loads the page" | shipped v0.17.94 (already the default; test added) | none |
| "left right arrow keys should go left and right on these maps" | shipped v0.17.93 | none |
| Theme revert: "i want the sliding function, but i liked what the cards showed" | shipped v0.17.92 | none |
| Head start glitch: "switch rapidly between even and black +1 if you're in the middle" | shipped v0.17.92 | none |
| Escape sizes: "have escape go down to 8x8", "increments of 2, up to 18x18" | shipped v0.17.92 | none |
| Custom maps carousel: "should feel like the iphone photos app" | shipped v0.17.91 | none |
| Map thumbnail "between the name of the map and the dot slider thing" | shipped v0.17.91 | none |
| Dots: "have these dots have the same slider feel as the other stuff" | shipped v0.17.91 | none |
| Escape: "it should be even number sizes... because there are 4 center squares" | shipped v0.17.91 | none |
| Escape mode: "the players start out in the center and need to reach the edge" | shipped v0.17.89 | bot strength is the coordinator's |
| "how do you make a new map in map editor???" | shipped v0.17.88 | none (+ New map always, Edit on your own maps) |
| Size/Fences: "type the numbers in on the right column, don't put those numbers there twice" | shipped v0.17.87 | none |
| Theme presets as a slider "to make it consistent with the new game page" | shipped v0.17.86, cards restored v0.17.92 | none |
| "make casual/competitive a slider similar to the others" | shipped v0.17.85 | none |
| "Size, Fences, Head start... 3 lines, each expanding as you hover", "if you click one, it stays expanded", "slide it without having to click" | shipped v0.17.84 | none |
| Custom maps panel: "shows one map... click left/right", dots, My maps/Public below, "open map editor", drag "reflect in the maps" | shipped v0.17.83 | none (0.17.84 folds the fence sliders into the Fences line) |
| Size: "the slider should appear where the size is.. maybe size can move left and a slider appears" | shipped v0.17.82 | Handicap keeps its fold (three sliders) unless he wants it matched |
| Sliders "need changing still... ALL the ranks, and a slider goes between them" | waiting on his pick | 0.17.81 already shows all ranks; coordinator is showing him designs |
| Bot level "should show all the levels, and you slide to highlight one"; Map the same | shipped v0.17.81 | none |
| Challenge card: "highlight when you hover", "slide... to expert, then grey the other levels out" | shipped v0.17.81 | none |
| "i prefer challenge the bot over beat the bot" | shipped v0.17.81 | none |
| "Bot level NEEDS to be a slider", "finish the other ui changes relating to this" | shipped v0.17.79 | none |
| Card table goal squares "a bit more greenish to match" the felt | shipped v0.17.80 | none |
| Presets bring their background: "make walnut preset black", "night should have blue", "card table could be dark blue as well" | shipped v0.17.78 | none |
| Rail: "this needs to be fixed... look cleaner" (no greyed Play/Zen) | shipped v0.17.77 | none |
| Play/New merge: "you either are playing a game or starting a new one" | shipped v0.17.77 | none |
| Theme presets: "have like a presets" + keep Fine-tune | shipped v0.17.75 | none |
| Walnut preset, Paper last and light: "a player may reasonably prefer maple vs walnut" | shipped v0.17.75 | none |
| Background color: "the light one, dark blue, black" | shipped v0.17.76 | none |
| Theme rename: "instead of look, maybe theme?" | shipped v0.17.73 | none |
| Shorter About credits | shipped v0.17.72 | none |
| Versions list collapse | shipped v0.17.71 | none |
| New game rework: map bar Standard / Center / Custom maps, Size and Handicap buttons, one Starting fences slider, level slider, White/Black fences | shipped v0.17.79 | Map is a slider too ("map should be the slider as well") |
| Challenge the bot (renamed from Beat the bot, his pick): "something sorta dramatic... don't take too much away from White/Black"; locks Expert; taunt behind the tap; a surprise that never blocks standard play | shipped v0.17.79 | Style 2 (dashed card), his pick |
| Taunt copy: "In order to prove your dominance... My one condition is I get to choose the starting side" | shipped v0.17.79 | none |
| Casual vs Competitive: no takebacks or evaluation in Competitive; eval on/off switch in Casual | shipped v0.17.79 | none |
| Guest profiles part 1: "Guest12345", change the name anytime, tester links set it | open | Build after New game; parts 2-3 (accounts) later |
| First-visit fixes (how-to-play card, fence tap targets, More options, pip labels, editor hints) | decided: one build; shipped v0.17.101 (More options left out: the three setting lines already fold away) | none |
