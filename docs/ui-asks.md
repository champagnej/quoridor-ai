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
| Rail: "this needs to be fixed... look cleaner" (no greyed Play/Zen) | shipped v0.17.77 | none |
| Play/New merge: "you either are playing a game or starting a new one" | shipped v0.17.77 | none |
| Theme presets: "have like a presets" + keep Fine-tune | shipped v0.17.75 | none |
| Walnut preset, Paper last and light: "a player may reasonably prefer maple vs walnut" | shipped v0.17.75 | none |
| Background color: "the light one, dark blue, black" | shipped v0.17.76 | none |
| Theme rename: "instead of look, maybe theme?" | shipped v0.17.73 | none |
| Shorter About credits | shipped v0.17.72 | none |
| Versions list collapse | shipped v0.17.71 | none |
| New game rework: map bar Standard / Center / Custom maps, Size and Handicap buttons, one Starting fences slider, level slider, White/Black fences | waiting on his pick | Comparison page https://claude.ai/artifact/VUZFL1SbxUN9A5okpvjKqJ, branch new-game |
| Beat / Challenge the bot: "something sorta dramatic... don't take too much away from White/Black"; locks Expert; taunt behind the tap; a surprise that never blocks standard play | building | Add subtle-to-dramatic button takes and the taunt to the New game page |
| Taunt copy: "In order to prove your dominance... My one condition is I get to choose the starting side" | building | Check each claim is true (any map, takebacks, thought process all game) |
| Casual vs Competitive: no takebacks or evaluation in Competitive; eval on/off switch in Casual | open | Fold into the New game build; challenge stays casual |
| Guest profiles part 1: "Guest12345", change the name anytime, tester links set it | open | Build after New game; parts 2-3 (accounts) later |
| First-visit fixes (how-to-play card, fence tap targets, More options, pip labels, editor hints) | waiting on his pick | One build or 2-3 versions? |
