# Changelog

The version shows in the app's About box. Every version stays in git history, and each published one has a tag
(for example `v0.11.5`), so you can check out or compare any of them. The live site only serves the newest.
Each heading has the release's date and time (Central), from its tag's commit (his ask, 2026-12-05); a version
with no tag keeps the date only.
Give each full update (`1.x.0`) about 20 summary bullets under a `### What …` heading.
The published changelog folds the patches leading to that release under its summary.

## 1.0.54

**Three new bot levels between Average and Good.** Steady, Solid and Sharp fill the big gap between Average and Good. On the level slider they are the three small steps between the two, and the one you pick is named under the slider. Each is about an even step stronger than the last, checked in bot-vs-bot games at laptop speed with both 10 fences and unlimited fences. They count toward your rating like the other levels.

## 1.0.53

**Change levels or switch sides mid-game, for everyone.** During a two-player game against the bot, tap Bot to change its level or take over its pawn. The board and move history stay intact. Lose after switching and the result says how many times you switched. It leaves Labs on Jason's yes (2026-12-15, recorded in night-briefs/asks.md): asked whether to ship it to everyone without Labs, he said "yes", because his players test on the normal app.

## 1.0.52

**Labs: change levels or switch sides mid-game.** With `?labs=1`, during a two-player game against the bot, tap Bot to change its level or take over its pawn. The board and move history stay intact. Lose after switching and the result says how many times you switched. Without Labs, nothing changes.

## 1.0.51

**Labs: 214 new small-board puzzles.** With `?labs=1`, Tactics adds 214 proven puzzles on 5x5, 6x5, 5x6, 6x6 and 7x7 boards where both sides hold fences. Without Labs, nothing changes.

## 1.0.50

**Labs: Analysis finds the same turning points on any device.** With `?labs=1`, the exact search for turning points counts positions instead of seconds, so a slow or busy device no longer misses a winning move. On slow devices the first graph point can take longer. Without Labs, nothing changes.

## 1.0.49

**Labs: similar Tactics puzzles are spaced apart.** With `?labs=1`, the next puzzle avoids one with the same idea as the last few you saw, as long as there are untried puzzles near your rating. Without Labs, nothing changes.

## 1.0.48

**Labs: the analysis proves more endgames.** With `?labs=1`, game analysis says "Proven" on late positions with few fences left. The prover behind that line is now faster and settles more of them. Without Labs, nothing changes.

## 1.0.47

**Labs: four-player seats follow the theme.** With `?labs=1`, the four seat colors in 4-player games change with the piece set and background, and stay easy to tell apart in light and dark themes. Without Labs, nothing changes.

## 1.0.46

**Tactics: no unproven puzzles.** The 2 engine-search middlegame puzzles and 14 fence puzzles the prover could not settle are removed, and a test now rejects any unproven puzzle in a served set. Nothing else changes.

## 1.0.45

**Labs: a cleaner game screen.** With `?labs=1`, each player is one plain row (pawn, name, win %, fences). The win % has its own slot all game, so your name no longer squeezes when it appears. The race lead sits beside "Your turn", and the how-to-move hint goes away after your first move. Without Labs, nothing changes.

## 1.0.44

**Stronger four-player bots.** The bots in 4-player games now count their unused fences when judging a position, so they stop throwing a fence away. In 2v2 team games they beat the 1.0.38 bots 62% of the time, and in free-for-all they also beat them. Two-player bots are unchanged.

## 1.0.43

**Labs: 39 more hard tactics.** With `?labs=1`, Tactics has 39 more proven hard puzzles on 5x5 to 7x7 boards where you and the bot both hold fences. Without Labs, nothing changes.

## 1.0.42

**Labs: your rating, better winning lines and phone fixes.** With `?labs=1`, games against the bot show your rating next to your name and its change after each game. Of two equally fast wins, the winning line now takes the one that leaves the winner further ahead. Short, narrow and sideways phone screens keep their buttons above the tab bar. More > About lists these under What's new in Labs, each with a link. Without Labs, nothing changes.

## 1.0.41

**23 new tactics for everyone.** Tactics now includes 23 puzzles where you and the bot both hold fences: 12 proven hard ones on small boards and 11 multi-move puzzles on 9x9. They need no Labs. The other multi-move puzzles, where only you hold fences, stay in Labs.

## 1.0.40

**Labs: tactics where both sides hold fences.** With `?labs=1`, Tactics has 23 new puzzles in which you and the bot both hold fences: 11 multi-move puzzles, and 12 proven hard ones on small boards. A wrong first move now says which tempting move loses and to what reply. Without Labs, nothing changes.

## 1.0.39 (2026-12-08 12:38 PM)

**A stronger bot on Escape.** On maps where a few fences can seal off a route, such as Escape and Race to the edge, the bot now races to seal its own route and watches for yours. The standard 9x9 bot is unchanged.

## 1.0.38

**Labs: 4 players on every map.** With `?labs=1`, the 4 players tab has the same Map slider as 2 players: Standard, Center, Escape and Custom. Center and Escape work with four pawns, each seat can be a person or a bot, and the map editor can make four-seat maps (pick a seat, then place its start and goal squares). Four-seat maps save, back up and sync like other maps. Older versions of the app never see them, so they can't break there.

## 1.0.37 (2026-12-07 9:30 PM)

**Space walks a tactic.** When you analyze a Tactics puzzle, Space plays the next move of its line. On your own try, Space plays the engine's best reply once it is sure, and says it is waiting until then.

## 1.0.36 (2026-12-07 9:15 PM)

**4 players looks like 2 players.** Goal squares are tinted the same way in both: White's goal in the same light tint and Black's in the same dark tint, with Green's and Blue's goals in their own colors. A corner that is two players' goal is split in half, and the hill's center square is split four ways. The player strips show fence bars, and on a computer they stack one per row, so names aren't cut short.

## 1.0.35 (2026-12-07 9:02 PM)

**No more flicker between two choices.** Dragging a slider and resting between two choices could flip the page back and forth. The page no longer shifts sideways when a scrollbar appears, and you now drag a little past the line before it switches.

## 1.0.34 (2026-12-07 8:54 PM)

**Sliders switch as you drag.** Dragging across Vs bot, 2 players, 4 players and Online now changes the page under your finger or mouse, not only when you let go. The More tabs, My maps and Public, and the How to play pages do the same.

## 1.0.33 (2026-12-07 8:43 PM)

**Tactics in a half-screen window.** If you had opened Maps first, Tactics in a narrow or tall window showed no board and stacked its text. It now draws normally, and so do Theme and More after Maps.

## 1.0.32 (2026-12-07 3:48 PM)

**Sync your phone and computer.** Copy your sync link in Settings and open it once on the other device. Tactics rating and tries, finished games and maps then stay in step. A game in progress stays on the device where you started it.

## 1.0.31 (2026-12-07 3:14 PM)

- **Labs Tactics: 5 new puzzles.** Three you have to calculate out, and two from the middle of a game. The middlegame
  answers are the engine's best moves, not a proof.

## 1.0.30 (2026-12-07 3:03 PM)

- **A losing side keeps running for its goal.** In puzzle answers and Analysis it no longer walks backwards to drag
  the game out by a turn.

## 1.0.29 (2026-12-07 2:55 PM)

- **No more move dots and a fence at once.** On phones, a tap on your pawn only picks the pawn, and showing a fence
  puts the pawn down.

## 1.0.28 (2026-12-07 2:35 PM)

- **Map editor: no more "goal square is on a barrier".** A barrier placed on a goal replaces it, and a goal placed on
  a barrier replaces the barrier. Undo brings both back.

## 1.0.27 (2026-12-07 2:31 PM)

- **Tactics: your pawn shines instead of wearing a blue ring.** It has a soft glow in its own color and a spot of
  gloss, and the other pawn stays flat.

## 1.0.26 (2026-12-07 2:11 PM)

- **Tactics: keep trying.** After a wrong move the board stays open, so just play your next idea.
- Analyze shows up only after you solve a puzzle or give up. It holds the whole solution to step through, and a
  **Back to puzzle** button takes you back.
- The step arrows stay put, quick taps no longer zoom the page, and Analysis keeps a bigger board on phones.

## 1.0.25 (2026-12-07 2:03 PM)

- **Tactics: say if a puzzle was good or bad.** Two thumbs show up once you solve it or see the answer. They are
  optional, and tapping the same one again takes it back.
- Your votes are saved with your tries, and your rating does not change.

## 1.0.24 (2026-12-07 2:00 PM)

- **Tactics: every puzzle has its own link.** Copy the address bar to share the puzzle on screen. It opens unsolved,
  and Next brings you back to the one you left.
- **Tactics: one main button.** It says Give up until the puzzle is done, then Next puzzle.

## 1.0.23 (2026-12-07 1:22 PM)

- **Tactics: a puzzle you come back to always starts fresh.** Before 1.0.22, once every Labs puzzle was tried, each
  Next opened a used puzzle already solved, with no move to make. 1.0.22 fixed that, and now it also holds for puzzles
  solved before the tries log began.
- **Tactics: the Daily puzzle button no longer opens on the answer** when you've already solved today's puzzle.

## 1.0.22 (2026-12-07 12:56 PM)

- **Winning lines play the strongest moves for both sides.** The winner takes the fastest win and the other side
  holds out longest, in Tactics and in Analysis when the position is small enough to solve. Four small puzzles turned
  out to be win in 5, not 6.
- **Puzzles match your level.** Opening Tactics or tapping Next gives a puzzle you have not tried, near your rating.
  Tactics no longer opens on the Daily puzzle, and its button still works.
- **See the answer before moving on.** Next unlocks when you solve the puzzle, or after Show answer and two taps
  of the arrow.

## 1.0.21 (2026-12-07)

- **Labs: 44 multi-move tactics.** Up from 10. Three of the first set had more than 20 fences between the board and
  your hand, which no real game has, so they are gone.

## 1.0.20 (2026-12-07 12:31 PM)

- **Tactics shows which side is yours.** Your pawn wears a thick blue ring, so one look at the board is enough.
- **Puzzle ratings move.** When you solve a puzzle on the first try, its rating drops by what yours gains, and a
  miss raises it. Misses from before the ring don't move the puzzle, and your own rating is unchanged.

## 1.0.19 (2026-12-07 12:18 PM)

- **Labs: multi-move tactics.** With `?labs=1`, Tactics serves 9 × 9 puzzles that ask for 3 to 5 moves with two
  fences among them. An exact solver checked that each of your moves is the only one that wins, and the replies are
  the longest defence. The normal puzzles are unchanged.

## 1.0.18 (2026-12-07 12:08 PM)

- **Tactics has a rating.** You start at 1200. It goes up when you solve a puzzle on the first try and down when you
  miss, and your past puzzle tries count. Each puzzle's rating is a starting estimate from how long and hidden the win is. It is
  not measured from players yet.

## 1.0.17 (2026-12-07 11:49 AM)

- **Tactics keeps your results.** Each puzzle try is saved with its solve time, with a summary line and a button to
  copy them. If you send your games, puzzle results are sent too, and a save link brings them to another device.

## 1.0.16 (2026-12-07 11:18 AM)

- **Playing an old version no longer deletes your saved games.** Old versions share this device's saved games, and
  they still removed everything past 200. Now they keep them all too.

## 1.0.15 (2026-12-07 11:10 AM)

- **Your saved games are no longer deleted after 200.** This device keeps them all. Only if its storage fills up are
  the oldest games already sent to the server removed to make room.
- **New game early on no longer counts as a resignation.** While the button still says Abort, starting a new game
  drops the old one with no result.

## 1.0.14 (2026-12-06 9:23 PM)

- **Tactics: you always move up.** The board turns so the side to move starts at the bottom, and a line under the
  title says "Black to move, reach the top" (or White).
- **Tactics: open any puzzle in Analysis.** Analyze, next to Show answer, opens the position with the moves played so
  far. Back to tactics returns to the same step.
- **Tactics: the step counter counts your moves,** for example "Move 2 of 8 · Black e7", so it matches "Win in 8".

## 1.0.13 (2026-12-06 8:11 PM)

- **The rows under Map follow your finger.** While you hold and drag the Map row, Size, Fences and the rule line
  now change with it, the way the board already did, instead of waiting until you let go.

## 1.0.12 (2026-12-06 8:04 PM)

- **Turn move confirmation off on a phone.** More > Settings > Confirm moves. It's on by default, as before. With it
  off, a tap plays the move at once, which helps in fast games. It works in every mode, Tactics included, and only
  shows on touch screens.

## 1.0.11 (2026-12-06 7:56 PM)

- **Black's goal row stands out on the default board.** It was a shade away from the plain squares, so in a puzzle
  it was hard to tell which way Black was heading. It's now a darker brown, like the black pawn. A fix for this on
  12/5 only worked after you picked a goal color in Customize, so most people never saw it.

## 1.0.10 (2026-12-06 4:49 PM)

- **Tactics is open to everyone.** 308 puzzles where exactly one move wins, each proven by the solver. Pick Tactics in
  the menu. The puzzle set downloads the first time you open it, so the app starts as fast as before.
- **4 players, with bots in any seat.** Choose Player or Bot for each seat. Two bot seats play as a team, and in
  testing the bot pair won 75% of games against two plain search bots.
- **An update never swaps the app out from under a game.** Each version keeps its own saved files now.
- **Fixes from a full review.** A deadlocked map no longer shows a proven win. The solved-map card counts plies
  correctly and keeps its verdict when you change the head start. Online play and the Perfect level stay in Labs.
- **The changelog page sums up each full update.** 1.0 now opens with 20 lines on what it added, and the patches
  that led to it fold underneath.

## 1.0.9 (2026-12-06 8:48 AM)

- **No more phantom mistakes in game review.** A move could get "?" or "??" when the search had barely looked at
  it. Now a flagged move is checked with a full search of the position after it. In a review of a real game, 7 of
  45 flags were phantoms, and all 7 are gone. The real blunder and mistakes in that game are still marked.

## 1.0.8 (2026-12-06 7:25 AM)

- **"Proven" now means proven in waiting games.** The waiting-game solver could call a won position lost. A check
  against brute force found 71 wrong claims in 307. It now claims only what holds against every reply: 0 wrong in
  over 10,000 checked. Where its tables can't tell, a capped exact search decides, and a search that runs out claims
  nothing.
- **Your 11x5 game still finds where you lost.** Analysis says "Lost by you at 39 (va11), hc2 or vc3 kept it" in
  about 4 seconds. It no longer lists the earlier swings at moves 31-34, which are too big to prove exactly.
- **Expert no longer follows a wrong win in a waiting game.** It still plays proven wins, such as hc2 at move 38 in
  that game.

## 1.0.7 (2026-12-06 12:40 AM)

- **The code is now free under the AGPL, the license lichess uses.** Anyone may use, change and share it. Anyone
  who runs a changed version for others must publish their source code too, so no one can take it private. Kyutae
  Lee's original 2019 code keeps its MIT notice in LICENSE-MIT. More links to both.

## 1.0.6 (2026-12-05 11:55 PM)

- **The bot no longer replays the same game.** When two moves are almost equally good, it now picks one at random.
  A move only counts as almost equal if it got at least half the searching of the best one and its win chance is
  within 1.5 points. So the bot stays as strong as before: with the change on, it won 55 of 100 games against itself
  with the change off. Kevin repeated his first 9 moves in his second game, and the bot answered the same way. Now
  20 replays of the same moves give 2 different games at Expert and 5 at Strong. Bot 1.0.6.

## 1.0.5 (2026-12-05 11:06 PM)

- **Tap your name under the board to change it.** Enter saves, Esc cancels, and an empty name goes back to "You".
  It is the same name a tester link sets, so your games carry it from then on.

## 1.0.4 (2026-12-05 11:00 PM)

- **A shared game names the player who sent it.** When you open a game from a shared link, the strip under the board
  shows the sender's name, or "Player" if the link has none, instead of "You".

## 1.0.3 (2026-12-05 10:46 PM)

- **The first-visit welcome card is readable on short phone screens.** It used to take the width of the small board
  picture, which on some phones left it one word wide behind the New game options. It now sits in the middle of the
  screen at full width.

## 1.0.2 (2026-12-05 8:49 PM)

- **Fixes for the sliding rail and How to play.** A drag that ended off the rail no longer opens pages when the
  mouse passes over the rail later. The arrow keys on the rail no longer also turn the How to play page or step
  through a game in Analysis. Maps stays lit while the map editor is open over Analysis. A sideways swipe turns the
  How to play page on a phone. More opens at the top again on a short computer window. Board moves no longer make
  the rail check its place.

## 1.0.1 (2026-12-05 8:41 PM)

- **How to play fits a computer screen with no scrollbar.** The rule rows are a little tighter, so the page buttons
  stay on screen. On a very short window the panel scrolls instead of the whole page.

## 1.0.0 (2026-12-05 8:40 PM)

- **Version 1.0.0, the first full release.** It plays the same as 0.17.119. It marks the point where the game is
  ready to share. Expert won all 13 even games against Jason on the classic 9×9 board. A new player can learn the
  game from How to play. Maps are easy to make, edit and share. It works on phones and computers.
- **Next up for 1.1.0: a bot that wins on any map you design.**

### What 1.0 adds (summary through 0.17.119)

- **Bot levels on every map.** Play any level from Novice to Expert on standard boards and custom maps.
- **Expert on the classic board.** Expert won all 13 even games against Jason on 9×9.
- **Bot search on slower phones.** Strong and Expert start thinking while you decide your next move.
- **Fences on big boards.** The bot weighs how far spare fences can stretch each route and how many fences it takes to seal a corridor.
- **Live win chance and lead.** See the bot's estimate of your win chance alongside how many moves you're ahead or behind.
- **Custom map designs.** Set the width and height from 5 to 19 and place barriers, fences, starting squares and goals.
- **Map editor.** Drag to paint, use Undo or Redo and play-test your map before saving.
- **Public and private maps.** Browse seven featured maps, share a map by link or save a private copy.
- **Game review.** Replay saved games with a win chance graph, mistake marks and an accuracy score for each side.
- **Best moves and variations.** Step through the bot's lines or try your own, with an Infinite option for a deeper search.
- **Standard, Center and Escape.** Race to the far edge in Standard, the center square in Center, or any edge from the middle in Escape.
- **Custom starting odds.** Give either side extra opening moves and set each side's fences from 0 to 99 or unlimited.
- **Casual and Competitive rules.** Competitive disables Undo and Redo and shows the win chance after the game ends.
- **Challenge the bot.** Expert picks the side it wants on your setup.
- **How to play.** Two pages cover six illustrated rules and show how to move a pawn and place a fence.
- **Touch and mouse controls.** Select your pawn, then tap a legal square or drag the pawn there.
- **Phone and desktop navigation.** Switch pages with the bottom bar on a phone or the side rail on a computer.
- **Five themes.** Pick Walnut, Maple, Card table, Night or Paper and fine-tune the board, pieces and accent color.
- **Share and export games.** Send a link that opens the whole game at your current move or export games to a file.
- **Private save link.** Open your games and maps on another device without an account.

## 0.17.119 (2026-12-05 8:36 PM)

- **The highlight in the side rail and the bottom bar now slides between places.** Tap a place and the box glides
  there, like the other sliding switches. Drag along the rail and each place opens as you pass it. The arrow keys
  move it too.

## 0.17.118 (2026-12-05 8:28 PM)

- **How to play now fits on two pages.** Page 1 has the six rules. Page 2 shows how to move your pawn and place a
  fence in this app, with a picture of a fence waiting to be confirmed, and the app's extras. Switch pages with the
  1 2 buttons, a swipe or the arrow keys.
- **The bottom bar stays at the bottom of the screen on an iPhone.** Safari could leave it partway up the screen
  after leaving a scrolled page. Every page and tab now opens at the top, and the bar is placed again after the
  keyboard closes.

## 0.17.117 (2026-12-05 8:19 PM)

- **Switches and sliders now use your accent color.** The picked option on every switch, like Raised or Outlined,
  used to be white or cream whatever the accent. Slider knobs and their filled part follow the accent too, also in
  Safari on an iPhone, which drew them white before.
- **The Amber accent is a softer copper.** It was a bright orange that clashed with the Maple board. Text on it still
  reads clearly in light and dark mode.
- **The About page is now called More.** It holds How to play, your games, Settings and About, so one name covers
  them all. The bottom bar and the side rail say More, with a new icon.

## 0.17.116 (2026-12-05 8:09 PM)

- **Night's goal row works with Ivory pieces.** The light goal shade on Night is a touch deeper, so an ivory pawn
  still stands out on it. Fine-tune no longer crosses out Ivory on Night.

## 0.17.115 (2026-12-05 8:07 PM)

- **Fences: one slider for both sides.** New game's Fences row now has a "Same" box, ticked by default, so one
  slider sets White and Black together. Untick it for a slider each. A map or saved setting with different counts
  opens with the box unticked.
- **Longer sliders.** With Square or Same unticked, the two sliders start a little further left, so each one is
  longer. The box and the numbers on the right stay where they were.

## 0.17.114 (2026-12-05 8:04 PM)

- **Pick your pawn to move it, like lichess and chess.com.** The lit squares show only after you tap or click your
  pawn. Then tap a lit square, or drag the pawn there. A drop anywhere else snaps it back. Tap the pawn again, press
  Esc, or tap an empty spot to put it down. On a touch screen a step no longer needs Confirm, since picking the pawn
  is the safety step. Fences still preview and wait for Confirm or a second tap, and a fence never starts while the
  pawn is picked.

## 0.17.113 (2026-12-05 7:59 PM)

- **A new map editor, built for designing.** The board takes all the room that's left. The tools, the size, Undo
  and Redo, the check, Play test and Save are all on screen with no scrolling, even on a phone. Each tool shows
  what it puts on the board, in the board's colors. Name, starting fences, Public or Private, Share and Delete are in
  Settings, one tap away.
- **Switch maps without leaving.** Tap the map's name for a menu of your maps, each marked Public or Private, plus
  New map. If you have unsaved changes, it asks for a second tap first.
- **A second layout to try.** Open the app with `?editor=2` for a full-bleed board with a floating tool dock, the
  name typed in the header, and board edges you drag to resize. `?editor=1` goes back.

## 0.17.112 (2026-12-05 7:50 PM)

- **Send a game to anyone.** Copy link in Analyze now makes a link that carries the whole game, so it opens on
  any phone or computer, at the move you were on. The person who opens it sees who it came from.
- **Your save link.** About > Settings has a private link that opens your games and maps on another device, as the
  same player. There is no account to make. Keep it private, since anyone with it plays as you.

## 0.17.111 (2026-12-05 7:46 PM)

- **Seven featured maps.** The Public list now shows Circle, Barriers, Diagonal, Corner run, Soccer,
  Crossroads and Chaos, in that order, and they all fit on one phone screen.
- **Cleaner map rows.** Thumbnails sit in a fixed column so the names line up. In My maps, each map says Public or
  Private in small text under its name, and a tap flips it. In Public, maps you already have say "In My maps".
- **Accent color.** Fine-tune has a new Accent row for the main buttons and highlights. Each look has its own:
  Walnut uses a softer honey, Maple keeps amber. Accents that would make button text hard to read are crossed out.
- **Your name.** About > Settings has a "Your name" field. Games show it in place of "You".

## 0.17.110 (2026-12-05 7:21 PM)

- **Goal squares stand out from the board.** On the default Walnut look, the near goal row was almost the same
  brown as the plain squares. It is lighter now. Night, Paper and Card table had the same problem and got clearer
  goal shades too. Fine-tune now crosses out any goal color too close to the squares.

## 0.17.109 (2026-12-05 7:16 PM)

- **How to play stays its own tab.** Jason picked the version with every rule on one page, so the card-deck version
  is gone from the code. Nothing changes on screen.

## 0.17.108 (2026-12-05 7:13 PM)

- **How to play explains more of the app.** New lines cover Casual or Competitive, Abort or Resign, and Zen. The
  touch line mentions tapping a preview again to confirm.
- **Hover notes on a computer.** Pointing at Fences, Head start, Rules or Abort says what it does.
- **Games list.** A game's code reads "Game r5f1" instead of a bare "r5f1".

## 0.17.107 (2026-12-05 7:10 PM)

- **End of a game.** New game comes first, full width, then Analyze game and Close. A short line says what Analyze
  does. The level rating is marked optional and sits smaller below.
- **The bubble by your name.** In your first two games, the hint under the status line now says what it shows: your
  chance to win as the bot sees it, and your lead in the race. It also mentions you can tap a preview again to
  confirm.
- **A stray orange dash is gone.** It was left over from the bot's thinking bar, and it now clears when your turn starts.

## 0.17.106 (2026-12-05 7:05 PM)

- **Fences on a phone.** A tap goes to the nearest line between squares, horizontal or vertical by whichever is
  closer, and lands where your finger is. A near miss still counts, and only the middle of a square is left alone. A
  fence that can't go there now says why, like "Fences can't overlap or cross", instead of doing nothing.
- **Tap again to confirm.** Tapping the previewed move or fence a second time plays it.
- **Confirm is closer.** On a phone, Cancel, Confirm and the other buttons sit right under the status line instead
  of at the foot of the screen.

## 0.17.105 (2026-12-05 6:59 PM)

- **Maps page.** The map editor page is back, and it's in the side bar as Maps. It lists your maps and the public
  ones, with New map, Edit, and "Edit a copy" for someone else's map. In Custom, one "Map editor" button takes its
  place, and tapping the shown map opens the page with that map picked out. The empty My maps card opens it ready to
  draw.
- **Public or Private.** The editor has a Public | Private switch right above Save, with a line saying who can see
  the map. New maps start Public. A copy of someone else's map starts Private.
- **Update banner.** Later now brings back whatever was on screen, instead of leaving a bare board. The banner also
  says a game in progress picks up where you left it.
- **First visit.** New players start on Novice. The welcome card says games are saved to help the bot, with a link to
  the setting.
- **Fixes.** A map opened from a link joins My maps as private and doesn't interrupt a game. A saved game that can't be
  replayed opens New game instead of a blank screen. Public maps load again after being offline. Undo works when the
  bot had a head start, a crashed bot restarts, and the app icon loads.

## 0.17.104 (2026-12-05 6:46 PM)

- **Link previews.** A texted or posted link now shows the game's name, one line about it, and a picture of the
  classic board in Walnut, instead of a bare address.

## 0.17.103 (2026-12-05 6:44 PM)

- **Theme's Fine-tune rows drag.** Press on Background, Board, Piece colors, Goal rows or Your fences and drag
  across: the ring follows the pointer from swatch to swatch, picking as it goes, and skips the crossed-out ones.
  Raised / Outlined slides and drags like the other pills. Each pick takes about 6 ms, so a fast sweep doesn't lag.
- **Arrow keys on the side bar.** With Play, Theme or About focused, Up and Down open the place above or below.

## 0.17.102 (2026-12-05 6:40 PM)

- **My maps starts empty, not with someone else's map.** With no maps of your own, Custom shows one "Create a map"
  card where the map would be, and the start buttons wait until there is a map to play.
- **Growing a board keeps the pawns home.** A pawn on its home edge stays on the edge, and one in the centre column
  stays centred, when the map editor's board gets bigger or smaller.
- **Deleting a map is easier to finish.** "Tap again to delete for good" now waits 8 seconds and counts down, and the
  Delete button is a full button clear of the bottom bar.
- **Saving says so.** New game shows "Saved:" and the map's name after you save.

## 0.17.101 (2026-12-05 6:33 PM)

- **New players get the game explained.** A first visit shows a short welcome over the board, with a way to the
  rules. The first two games say how to move and place a fence under the status line.
- **How to play.** A new How to play page in About, with a small board for each rule: the goal, a step, fences,
  jumps, the side step when a jump is blocked, and what fences can't do. Then one line each on custom maps, Escape,
  fence counts and head start. New game has a How to play link by its title.
- **Easier fences on a phone.** A tap near the edge of a square places the fence in the line beside it, in a game
  and in the map editor, since the lines are only about 9 px wide.
- **Clearer labels.** The start buttons say "Play as White" and "Play as Black". The fence bars read "10 fences", and
  the lead reads "2 moves ahead". The map editor explains each tool in one line.

## 0.17.100 (2026-12-05 6:14 PM)

- **The changelog shows each update's time.** Every version now reads like "2026-12-05 6:00 PM", taken from when
  it was released. A few early versions without a release tag keep the date only.

## 0.17.99 (2026-12-05 6:13 PM)

- **About's Games / Settings / About switch slides like the others.** It uses the same sliding amber pill as Bot
  level, Map and Rules, with the same drag, arrow keys and quick slide on a tap.

## 0.17.98 (2026-12-05 6:11 PM)

- **Challenge the bot: the card becomes Accept.** The first tap turns the same card, in the same spot and size, into
  Accept the challenge, and the bot's taunt takes the place of the settings, Rules and White/Black above it. A second
  tap starts the game, so a double click or double tap plays at once. I decline sits under it, brings everything back
  and slides the bot level back to where it was.
- **Size, Fences and Head start no longer jump.** Pointing at a line used to shove its value left and back. The
  sliders now fade into space that is always there, so the value never moves.

## 0.17.97 (2026-12-05 6:00 PM)

- **Custom maps: dots and maps move together.** Tapping a dot slides the maps the same way as a swipe or an arrow
  key, and a dot two away slides two maps in one motion. With more than seven maps the row of dots slides so the
  amber one stays near the middle, and the end dots shrink as they leave, like the iPhone's. The amber dot and the
  row move frame by frame with the map, under your finger too. Dragging along the dots scrubs one map per dot, and
  quick arrow presses add up.

## 0.17.96 (2026-12-05 5:54 PM)

- **Walnut is the default theme.** A new player starts on Walnut, and Reset to default goes back to it. Saved themes
  stay. The cards now run Walnut, Maple, Card table, Night, Paper.
- **No lag switching themes.** A click now takes a few milliseconds (it was over 3 seconds for Paper then Maple), and
  the colors switch at once with no fade.

## 0.17.95 (2026-12-05 5:50 PM)

- **Theme cards switch instantly.** Each click used to work out every Fine-tune color by restyling the whole page,
  about 30 times (around 2 seconds); now the colors come from a tiny hidden copy of the stylesheet and are
  remembered, Fine-tune only redraws while it is open, and quick clicks apply just the last one.

## 0.17.94 (2026-12-05 5:46 PM)

- **First visit is the classic game.** A brand-new player starts on Standard 9×9, 10/10 fences,
  Even, Casual, with White moving first; returning players keep their own choices. A new test loads the real page
  in a clean browser and checks both.

## 0.17.93 (2026-12-05 5:43 PM)

- **Arrow keys browse Custom maps.** While the panel shows, Left and Right slide to the previous or next map, the
  same as a swipe, unless you're typing in a field or on a slider. Quick presses each move one map.

## 0.17.92 (2026-12-05 5:40 PM)

- **Theme cards are back.** The five preset cards with their mini boards return exactly as before 0.17.86; only the
  sliding stays. The amber outline slides card to card, dragging along them previews each theme live, and tapping a
  card still picks it.
- **Smoother sliders.** Head start, Fences and Size thumbs now glide with your finger, and the value only changes
  once the thumb is well past halfway, so it no longer flickers between Even and Black +1 in the middle. Head
  start's value keeps one width, so the slider doesn't shift under you.
- **Escape sizes run 8×8 to 18×18** in steps of 2.

## 0.17.91 (2026-12-05 5:34 PM)

- **Custom maps swipe like photos.** Drag the map sideways and the next one slides in beside it. It follows your
  finger, stretches back past the first or last map, and settles on a spring; a quick flick moves one map. Each map
  shows a small picture under its name. The ‹ › buttons are gone (arrow keys still work).
- **The dots drag like the sliders.** Slide along them and the map changes as you pass each one; hold past the end
  to keep going. Tapping a dot still jumps there.
- **Escape uses even sizes** (6×6 to 18×18), so the middle is four squares and the pawns start on two of them.
- Maps saved while testing on a local dev server no longer go to the public list.

## 0.17.90 (2026-12-05 5:30 PM)

- **Expert thinks up to 10 seconds on 18×18 and 19×19** (was 5). On big boards each search is slower, and in an
  Escape game 5 seconds was only enough to tie a winning move with a losing one. It still moves sooner when it
  has searched enough.

## 0.17.89 (2026-12-05 5:24 PM)

- **New game mode: Escape.** Both pawns start next to each other in the middle, and the first to reach any edge
  wins. It starts at 18×18 with unlimited fences; Size (5 to 19, even sizes too) and Fences still change it, and
  Escape remembers its own fences. The Map row is now Standard | Center | Escape | Custom.

## 0.17.88 (2026-12-05 5:15 PM)

- **New map is easy to find again.** Custom maps has a "+ New map" button, and an "Edit" button beside it when
  the map shown is one of yours. "Open map editor" is gone.

## 0.17.87 (2026-12-05 5:12 PM)

- **Type the numbers.** Size and Fences show their numbers once, in the value column on the right, and you can
  type them there: width × height (with Square ticked, either one sets both), and White / Black fences, where ∞, "u"
  or anything over 99 means unlimited. The small numbers beside each fence slider are gone.

## 0.17.86 (2026-12-05 5:06 PM)

- **Theme presets slide.** Maple, Walnut, Night, Card table and Paper sit on one sliding row, like New game's.
  Drag across it and the whole app takes on each theme as you pass it; let go to keep one.

## 0.17.85 (2026-12-05 5:01 PM)

- **Rules slides too.** Casual | Competitive uses the same sliding row as Bot level and Map.

## 0.17.84 (2026-12-05 4:57 PM)

- **Size, Fences, Head start.** Three short lines under Map, each with its value on the right (9×9, 10/10, Even). Point
  at one and its sliders slide in, ready to drag. Click its name or value to keep it open until you click again. On a
  phone, tap to open. Handicap and the separate Starting fences slider are gone.

## 0.17.83 (2026-12-05 4:48 PM)

- **Custom maps without leaving New game.** Pick Custom maps and the board shows one map at a time. Use the arrows,
  a swipe or the dots under it to browse, and switch between My maps and Public. "Open map editor" edits the map
  shown if it's yours, or starts a new one.
- **The board follows the Map row.** While you drag along Standard, Center and Custom maps, the board shows each one.

## 0.17.82 (2026-12-05 4:41 PM)

- **Size opens in its row.** Tap Size and its slider slides in beside it, with Square and the size at the end. Tap Size
  or the size again to close it.

## 0.17.81 (2026-12-05 4:34 PM)

- **Bot level and Map show every choice.** Each is one row with a highlight that slides to the one you pick. Tap a
  label or drag along the row.
- **Beat the bot is now Challenge the bot.** Tapping it slides the level to Expert and greys out the others. Tap it
  again to go back to your level. The card lights up on hover.

## 0.17.80 (2026-12-05 4:28 PM)

- **Moss goal rows.** A new green goal color, now Card table's default, so the goals match the felt.

## 0.17.79 (2026-12-05 4:26 PM)

- **New game, reworked.** Bot level is one slider, Novice to Expert, and Map is the same kind of slider: Standard,
  Center (first to the center square wins) or Custom maps. Size folds under a button beside Map. One Starting fences
  slider sets both colors, and Handicap folds out White, Black and head start. A custom map keeps its own counts.
- **Rules: Casual or Competitive.** Casual is the default. Competitive has no Undo or Redo and hides the win chance
  until the game ends. In Casual, tap the win chance to hide it, and tap "Show win %" to bring it back.
- **Beat the bot sits under White and Black.** Tap it for the bot's challenge, then Accept. It locks the level at
  Expert, and the bot picks its side.

## 0.17.78 (2026-12-05 4:04 PM)

- **Presets bring their background.** Walnut picks the black background, Night and Card table pick dark blue, and
  Maple uses charcoal. You can still change it under Fine-tune, and the preset stays picked.

## 0.17.77 (2026-12-05 3:13 PM)

- **A cleaner side bar.** It is Play, Theme and About, plus Zen while a game is on. Play shows your game, or New game
  when there isn't one, so the separate New button and the greyed-out buttons are gone. One game at a time: to start
  over, Abort or Resign first. Closing About goes back to where you were.

## 0.17.76 (2026-12-05 3:05 PM)

- **Pick the background.** Theme > Fine-tune has Background in place of Mode: charcoal, dark blue, black or light.
  Light is the old light mode. A dark preset keeps the dark background you picked.

## 0.17.75 (2026-12-05 3:00 PM)

- **Theme presets.** The Theme page opens with five whole looks to pick with one tap: Maple, Walnut, Night, Card table
  and Paper, the light one. Each sets the mode, pieces, board, goal rows and fences together. Every part can still be
  changed under Fine-tune, and an edited preset shows as, for example, "Night, edited".

## 0.17.74 (2026-12-05 2:54 PM)

- **On 19×19 and 18×18 with more than 10 fences each, the bot plays the seal race.** In your center wins (mfme and
  4sz9) its attack fences became the walls of your seal, and it never sealed its own half. Now each side is scored
  by the fences it still needs to wall its open room off, plus 2 steps for every turn the other side is sealed first.
  The search also looks at fences that wall the route an attack would push you into, like your hr11. In 4sz9 it no
  longer plays vm9 at move 17 or hp8 at move 21. Games with 10 fences or fewer are unchanged. Bot 0.17.74.

## 0.17.73 (2026-12-05 2:19 PM)

- **Look is now Theme.** The side bar's button, its page title and the Settings button all say Theme.

## 0.17.72 (2026-12-05 2:16 PM)

- **Shorter credits.** About > About now says in two lines that this game is modified from Kyutae Lee's Quoridor AI,
  links his MIT license, and has a link to play the original. The source code link for this version stays.

## 0.17.71 (2026-12-05 2:14 PM)

- **The version list folds up.** About > Versions shows this version's headline and the newest four versions. The rest
  sit under "Older versions", which opens and closes with a tap.

## 0.17.70 (2026-12-05 2:06 PM)

- **Tester links.** Send someone https://champagnej.github.io/quoridor-ai/?from=alex and every game they play (and
  their saved maps) reaches you tagged "alex". The link's name stays in their browser, and About > Settings tells them
  it is sent. `node harness/pull-games.js` now ends with one line per player, and `node harness/players.js alex` lists
  alex's games.

## 0.17.69 (2026-12-05 1:44 PM)

- **White always moves first.** You pick a piece: White moves first and starts where the map's White start is, and
  Black moves second from the Black start, with the board turned so your piece is at the bottom. In New game, White
  and Black are the two buttons again. With a map picked, the starting fences read White and Black, and you get the
  count for the piece you play.
- **Beat the bot picks a color.** It compares the two setups, you as White or you as Black, instead of four. On a map
  that looks the same from both ends it takes White. This replaces 0.17.68's colors, where Black could move first.

## 0.17.68 (2026-12-05 1:39 PM)

- **Maps have a White piece and a Black piece.** The map editor no longer says You or Bot: it has White start, Black
  start, White goal, Black goal, and Starting fences for White and for Black. So an uneven map can be balanced by
  giving one color more fences.
- **A pawn's color is the piece it plays, not who moves first.** You play White unless Beat the bot hands you the
  map's other end, and then you're Black. Who moves first is a separate choice, so Black can move first. New game's
  buttons now read Move first and Move second, both as White. Analysis shows each saved game in its own colors.

## 0.17.67 (2026-12-05 1:32 PM)

- **Abort a game you started by mistake.** Until your third move, the Resign button reads Abort (tap twice, like
  Resign). The game is dropped instead of lost: it doesn't count as a loss or a resignation, and the Games list shows
  it as Aborted. New game opens right away.
- **No old games left in progress.** Each time the app opens, any unfinished game other than the one it picks back up
  is closed as aborted, so the Games list has no stale Continue buttons. Your old 12/4 games show as Aborted.
- **Edit your maps.** Your own maps have an Edit button, in My maps and in Public. The editor's title reads "Edit"
  and the map's name, and Save writes over the map, so its public copy updates under the same entry. A link you shared
  before an edit still opens the old version, since the link holds the map itself.

## 0.17.66 (2026-12-05 1:25 PM)

- **Beat the bot picks its side in about a second when it's easy.** On a map that looks the same from both ends, with
  equal fences and no head start, it only decides who moves first, and a close call goes to moving first. On other
  maps it takes one quick look at every setup at once, and looks longer only when no setup is clearly best. On your
  Test for bot map it took about 1 s, where it used to run four long searches in a row (about 20 s on 19×19).
- **A map's starting fences now go with its side.** When the bot picks the other end of the map, each player gets the
  fence count of the side they play, so an uneven map can be balanced with fences. The bot counts this when it picks.

## 0.17.65 (2026-12-05 1:14 PM)

- **A dead-lost race reads 0%, so the bot offers to give up at 1% again.** From move 143 of your o6fm win, no fence by either side
  could change either route. It needed 97 steps to your 89, so it could only lose. It still read 2.6%, because it scored
  the step gap on a smooth curve made for races fences can still swing. Now a race nobody can change is scored like one
  with no fences left, and it reads 0.0% from move 141. The give-up offer and quick moves are back at 1% (3% in 0.17.64).
  Bot 0.17.65.
- **About shows what changed in each version.** Under Versions there's a link to the full list of changes, each with a
  link to play that version, and a line saying what the current version added.

## 0.17.64 (2026-12-05 12:27 PM)

- **On 19×19 (and 18×18) the bot knows when it's lost, and offers to give up.** In your o6fm win it read 18-26% for
  itself from move 142 on while 8 steps behind. It counted your spare squares as steps it could still force, but from
  move 94 no fence of its own could add a step to your route. Now a side that no fence can lengthen counts no spare
  room. Its read at moves 142 and 160 is about 3%. It also stops scoring its seal cost once the board is split, where
  that number jumped between 1 and 9 for no real reason.
- **It offers to give up at 3%, not 1%, and thinks quickly once it's lost.** A lost read on 19×19 settles near 2-3%, so
  it never got under 1% and took a full 5 seconds on every move to the end. It's still only an offer you can decline.
  Bot 0.17.64.

## 0.17.63 (2026-12-05 11:35 AM)

- **On 19×19 (and 18×18) the bot reads the game more honestly.** In your o6fm win it read 65% for itself at move 89 while
  you were clearly ahead. It now reads about 8% there. Two changes did it. Open space in a half counts at full weight on
  these boards, not half. And a half the size of the whole region no longer counts as "one fence from sealed". At moves
  45 to 52 it thought its wide open half needed 1 fence to seal, when it really needed 7 to 11. Smaller boards are
  unchanged. Bot 0.17.63.

## 0.17.62 (2026-12-05 11:11 AM)

- **On 11×11 and 9×9 the bot is back to how 0.17.57 picked among winning moves.** The 0.17.59 rule (when it's sure it's
  winning, play the move that most improves the balance, not the one that gains the most steps) came from your 13×13
  games, and it stays on 13×13 and up. Bot against bot it won only 7 of 20 games from your 11×11 starts against
  0.17.57, the version that beat you twice on 11×11 this morning. Bot 0.17.62.

## 0.17.61 (2026-12-05 11:00 AM)

- **The app now tells you when a new version is ready, even if you never close it.** Your games kept running
  0.17.58 after 0.17.59 and 0.17.60 went live. A new version that finished downloading on an
  earlier visit waited quietly without showing the "Update now" banner, and an open tab only checked for one when it
  loaded. Now the banner shows for a waiting version, and the app checks again every 15 minutes and whenever you come
  back to the tab. This one still needs you to close every app tab once (or the installed app), then reopen it. Bot
  unchanged (0.17.60).

## 0.17.60 (2026-12-05 10:55 AM)

- **On 13×13 and bigger, the bot no longer sits still while you box it in.** In your two 15×15 wins it never moved off
  its start square. It read 99.9% and kept fencing your side while you built a roof over it and closed the sides (in
  esnw its route went from 15 to 45). At that read every move looked the same to it. Now a lead counts for less while
  both sides still have lots of fences and open space, so it can tell its moves apart. At your ply 13 in esnw it now
  plays ve12, which my forced-walk count rates the same as your vg12 (15 steps ahead, against even for vk7). At ply 11
  in a941 it no longer plays hb11 (15 behind by the same count). 11×11 and smaller are unchanged. Bot 0.17.60.
- **Export one game.** The analysis page has an "Export game" button next to "Copy link". It saves just that game as a
  file, in the same format as exporting all of them.

## 0.17.59 (2026-12-05 10:23 AM)

- **On big boards, a bot that is sure it's winning now lengthens your path before you can box yourself in.** In your
  next 13×13 game it walked every move from your 37 to 53 while you walked to your sealing spot. It counted your open
  side as steps it already had, so a real fence on your path scored almost nothing. Now your open side no longer
  counts when it picks among winning moves. What counts is what it has done to your route plus what its next fence
  would add (on an open board one fence adds nothing, but hf3 then ve2 adds 4), against its own route plus what your
  fences can still add to it. At each of those moves it now plays a fence that sets up a longer path for you or makes
  your seal cost more. 7×7 and 9×9 with 20 fences or fewer are unchanged. Bot 0.17.59.

## 0.17.58 (2026-12-05 10:15 AM)

- **On big boards, a bot that is sure it's winning now makes its lead safe instead of walking.** In your 13×13 win it
  read 100% from move 13 on and kept stepping forward, while you fenced its route from 18 to 36 steps and then sealed
  your own side. At your ply 17, ve13 would have sealed its corridor, so your fences could add 12 steps instead of 55.
  When every move reads as a win, it now plays the move that most improves the whole balance: both routes, what each
  side's fences can still add, and seal cost. At ply 17 that is ve13. 7×7 and 9×9 with 20 fences or fewer are
  unchanged. Bot 0.17.58.

## 0.17.57 (2026-12-05 5:53 AM)

- **Two fixes to the pick rule, found by an outside review.** The search used to stop early once the most-searched
  move could no longer be passed, even when another move was on track to replace it under the pick rule. It now keeps
  searching while such a move could still qualify. The rule also used to depend on the order the moves were listed in.
  It now compares every move to the most-searched one and plays the best that qualifies. 7×7 and 9×9 are unchanged.
  Bot 0.17.57.

## 0.17.56 (2026-12-05 4:58 AM)

- **The flatter win-chance curve now applies only on 18×18 and 19×19.** On fresh 15×15 starts the bot sealed its own
  region later with it, and it lost 6 of 8 against 0.17.51. In all 24 of those fresh games on 13×13, 15×15 and 19×19,
  the side that sealed first won. On 19×19 the curve has won 5 of 8 in all three tests, so it stays there. 15×15
  now plays like 0.17.51 plus the pick rule from 0.17.55. Bot 0.17.56.

## 0.17.55 (2026-12-05 4:29 AM)

- **The pick rule from 0.17.54 now applies from 11×11 up.** A move with at least half the looks of the most-searched
  one that reads at least 5 points higher gets played instead. Against 0.17.54 it won 6 of 8 on 13×13, winning both
  colors from two starts, and 10 of 20 on your 11×11 starts. 7×7 and 9×9 are unchanged. Bot 0.17.55.

## 0.17.54 (2026-12-05 4:14 AM)

- **From 15×15 up, the bot no longer plays a worse move just because it looked at it more.** The bot plays the move
  it searched most. In one 15×15 game it played hf10, which read 51%, over ha14, which read 64% with nearly as many
  looks, and a search 6 times longer agreed ha14 was better. Now a move with at least half the looks of the top one
  that reads at least 5 points higher is played instead. Against 0.17.53 it won 5 of 8 on both 15×15 and 19×19, and
  it won both colors from one start on each. Boards smaller than 15×15 are unchanged. Bot 0.17.54.

## 0.17.53 (2026-12-05 3:36 AM)

- **The flatter win-chance curve from 0.17.52 now applies only from 15×15 up.** On 13×13 it made the bot seal its
  own region later, and it won only 2 of 8 against 0.17.51 there. On 15×15 and 19×19 it won 5 of 8 each, because the
  side that's behind keeps fighting instead of walking. 11×11 and 13×13 now play exactly like 0.17.51, and 7×7 and
  9×9 with 20 fences or fewer are unchanged as before. Bot 0.17.53.

## 0.17.52 (2026-12-05 3:15 AM)

- **On big boards, a small lead no longer reads as a sure win.** On 19×19 with about 90 fences each, the bot read
  0% or 100% with routes only a few steps apart, even though the margin could still swing by 100 steps. The side that
  thought it had lost then just walked while the other side mazed it, with 60 to 75 fences unused. Now the win-chance
  curve flattens while the race can still swing a lot, measured by how far each side's fences can still stretch the
  other's walk. Once both sides are sealed in, the curve is as steep as before. Against 0.17.51 it won 5 of 8 on
  19×19 and 13 of 26 on 11×11 and 9×9. 7×7 and 9×9 with 20 fences or fewer play exactly as before. Bot 0.17.52.

## 0.17.51 (2026-12-05 2:21 AM)

- **The bot now knows about sealing.** It was your idea. You asked how far each side could be forced to walk if the other
  side kept fencing. That measure explains your unlimited-fence wins: you sealed your own region first in all 11 of
  your wins we checked, and the bot never did. The bot now scores two things on boards over 81 cells, and whenever
  both sides hold over 20 fences. **Region** counts the squares a side could ever be forced through: a sealed corridor
  is small, an open half of the board is big. **Seal cost** counts how many more fences a side needs to close its
  corridor, so each piece of a barrier counts as progress before the last piece lands. Against 0.17.50 it won 16 of
  26 (8 of 12 on 11×11 at 20-23 fences). 7×7 and 9×9 with 20 fences or fewer play exactly as before. The full story
  is in docs/sealing-territory.md. Bot 0.17.51.

## 0.17.50 (2026-12-05 2:05 AM)

- **The bot no longer throws away its own barrier moves.** After the search picked a move, a filter replaced any
  fence that changed no route and no threat, a rule from your 7×7 game where a winning bot dropped a useless fence.
  But the first piece of a barrier also changes nothing yet, so the filter threw those away too. In one bot-vs-bot
  game the search gave hh6 27,042 of 32,000 looks at 84% and the filter played ve7 at 70%. In another it swapped a
  fence at 55% for a pawn step at 41%, and that side lost by one step. Now the filter only breaks near-ties (within
  5 points). Against the old rule it won 16 of 26 from your 7×7 and 9×9 games and 12 of 26 on the bigger boards.
  Bot 0.17.50.

## 0.17.49 (2026-12-05 1:43 AM)

- **On 11×11, and whenever both sides hold over 20 fences, the bot looks harder at your answers.** Two ideas from
  Fable, tested overnight. First, when you have a strong block ready against the bot, the bot now gives extra
  attention to its own fences that take that block away, and you get the same credit when the bot thinks about your
  reply. Second, a fence that worked well anywhere in the search gets tried sooner everywhere else, since fences
  stay put. At 1 s a move it beat 0.17.47 in 18 of 26 games (10 of 12 on 11×11 at 20-23 fences, 5 of 8 on 11×11
  unlimited, 3 of 6 on 9×9 unlimited). At py97 ply 16 it reads ve4 at 56% instead of 63%. On 7×7 and 9×9 with 20
  fences or fewer it plays exactly as before (53 of 53 test positions identical). Bot 0.17.49.

## 0.17.48 (2026-12-05 1:20 AM)

- **Links to a position.** A link like `…/quoridor-ai/#game=9qmm&ply=8` opens that saved game at that ply, so
  positions can be sent straight to you.
- **Saved games are easier to tell apart.** Each row in About → Games now shows the start time, the map, the fence
  count when it isn't the default, and the game's code. Bot unchanged (0.17.47).

## 0.17.47 (2026-12-05 1:19 AM)

- **The bot now expects your answers to its threats.** Fable and Astra each found the same cause: when the bot
  thinks about your reply, your answers (vf4, ve11, ha4) change no route on the move you play them, so it gave each
  one almost no attention, and only a pawn step of yours got explored. Now a fence that was worth exploring for you
  two moves earlier gets tried again first, the way a chess engine remembers a killer move. At py97 ply 17 your vf4
  went from 146 looks at 6% to 26,532 looks at 40%, and at ply 16 the bot reads ve4 at 63% instead of 84%.
  Bot-vs-bot it tied 3-3 on 11×11 and won 10 of 16 from your 7×7 and 9×9 games. Bot 0.17.47.

## 0.17.46 (2026-12-05 12:03 AM)

- **Expert offers to give up when it's fully lost.** Once its exact solver proves a loss, or it reads under 1% on
  three of its searched moves in a row, a line reads "Expert AI gives up" with Accept and Keep playing. Accept ends
  the game as your win (saved as "Win, bot resigned"). Keep playing means no more offers that game. Your idea, to
  get through lost games faster and play more of them. Bot unchanged (0.17.43).

## 0.17.45 (2026-12-04 11:53 PM)

- **Type any starting fence count.** Tap the number next to either fence slider on New game and type 0 to 99. The
  slider still goes 0 to 20, then ∞. This is for stepping the bot up from 20 fences toward unlimited (25, 30, 40...)
  to find where it breaks down. Bot unchanged (0.17.43).

## 0.17.44 (2026-12-04 11:44 PM)

- **Maps screen fixed.** Hovering or picking a tall map (like Soccer) shrank the board's column, so the board slid
  under the map list and the board's squares showed through the rows. The board now stays put on the left, with
  the list on its own panel. On shorter windows, the page also no longer jumps up and down as you move between
  square and tall maps. Bot unchanged (0.17.43).

## 0.17.43 (2026-12-04 10:29 PM)

- **The bot can now see your quiet territory moves on boards bigger than 9×9.** To save time, it only looked at
  fences next to the two current routes or next to a pawn. Your hf5 (8ol8) and hj7 (4cid) were outside that list,
  so the bot could neither play them nor see them coming. That's where its false 92% came from. Now it also looks
  at fences beside the route each side would fall back on after its worst single block (Fable's design). At 8ol8
  ply 5 it finds hf5 for your side, and at 4cid ply 6 it picks hj6 over vb7. 7×7 and 9×9 play exactly as before.
  Bot 0.17.43.

## 0.17.42 (2026-12-04 9:42 PM)

- **Backup-route change rolled back.** You beat 0.17.41 on 9×9 (xtwr, by 2) and found the earlier bot stronger
  there, so the bot plays like 0.17.40 again, with the undo fix kept. Bot 0.17.42.

## 0.17.41 (2026-12-04 9:30 PM)

- **The bot looks for fences that cut a backup route.** Your lesson from 11×11 game 4cid: hj7 cut the route the bot
  would fall back on, so your next fence (ve7) took its route from 11 to 25. Such a fence adds no steps right
  away, so the bot never considered it. Now, for the next couple of moves it looks ahead, a fence that cuts the
  other side's backup route gets real attention. At 4cid ply 7 it no longer plays vb7 thinking it's at 81%. It
  reads about 62% and picks another move. Bot-vs-bot it's unproven (2 of 6 on 11×11), so your games decide it.
  Bot 0.17.41.

## 0.17.40 (2026-12-04 9:21 PM)

- **Undo no longer changes the bot's move.** In your 9×9 game lb7x, the bot played vb6 (wins every playout) the
  first time and hb5 (loses 5 of 6) after you undid and replayed. The bot only looked hard at fences that lengthen
  your route right away, so vb6 barely got searched. After an undo its leftover thinking had sampled vb6 a little
  low, and it never went back, even with 90,000 more searches. Now, on boards other than standard 9×9, every one
  of its own moves gets a fair look, and its first 12 moves always get a fresh, full search. Bot 0.17.40.

## 0.17.39 (2026-12-04 9:01 PM)

- **The empty-fence fix now covers the bot's last-ditch mode too.** Once it's below 3%, the bot tries to delay your
  finish, and that path skipped the 0.17.38 check. In your 9×9 game va3j it still placed a fence that changed
  nothing at 4%. Bot 0.17.39.

## 0.17.38 (2026-12-04 8:49 PM)

- **A lost bot stops placing fences that do nothing.** On boards other than standard 9×9, once its win chance is
  under 5%, a fence that doesn't lengthen your route gives way to one that does, or else to a step toward its goal.
  Before, it padded your winning margin with empty fences (your games gyf1 and wz1h). Bot 0.17.38.

## 0.17.37 (2026-12-04 8:41 PM)

- **Analysis has two tabs: Analysis and Moves.** The win chance graph, the best lines and the accuracy report now
  sit together on one tab instead of three.
- **The analysis board is clean by default.** With Show best moves off, the bot's best move is no longer drawn on
  the board. Your pawn's legal steps show only when you click or drag it, like lichess. Bot unchanged (0.17.36).

## 0.17.36 (2026-12-04 8:12 PM)

- **9×9 maps with their own goal squares use the any-size bot (bot 0.17.36).** Control the center 9×9 and other
  9×9 maps with custom goals now get the bot that beat him twice on 7×7. The regular 9×9 game, with far-row goals,
  keeps its learned net.

## 0.17.35 (2026-12-04 8:03 PM)

- **Expert stops overrating its fences on boards other than 9×9 (bot 0.17.35).** A spare fence now counts 0.6 of a
  step instead of 1.8, and fence potential 0.3 instead of 0.6. In his 7×7 center games it read 80-90% while 3 steps
  behind and walked into walls. From those positions the new prices won 10 of 10 against 0.17.34.

## 0.17.34 (2026-12-04 7:53 PM)

- **Expert no longer wastes a move on a fence that does nothing (bot 0.17.34).** On boards other than 9×9, a fence
  that changes neither route and nothing either side's fences can still do counts as a pass, and the bot plays its
  next most searched move instead. His 7×7 game llsh: sure it was winning, the bot put a fence behind its own pawn
  in a one-move race and handed him the lead.
- **Zen mode.** The Zen button at the end of the rail, or Z, hides everything but the board, the scoreboards and
  the win %.

## 0.17.33 (2026-12-04 7:43 PM)

- **One layout on every page.** On a computer, every page shows the board at the same size and spot, with the
  panel on the right. New game always shows its options, and the rail stays on screen in the map editor. The bot
  is unchanged (0.17.31).

## 0.17.32 (2026-12-04 7:18 PM)

- **Analysis arrows like lichess.** Start, Back, Forward and End are arrows, not words. Nothing on the page
  shifts when the summary, a hovered map or a map tab changes. The bot is unchanged (0.17.31).

## 0.17.31 (2026-12-04 7:13 PM)

- **Expert counts what fences in hand can still do (bot 0.17.31).** With 20 fences or fewer, it now adds up how
  many steps each side's remaining fences could still add to the other's route. A sealed route scores nothing.
  This is the gap between a side's distance now and its worst case, which his 7×7 center cup plan exploits.
  Against the old Expert from 15 positions of his 7×7 games, it won 19 of 30 and never lost both seats.

## 0.17.30 (2026-12-04 6:52 PM)

- **A new layout.** These are his round 3 picks. One rail holds every place instead of header buttons. New game,
  About and Analysis are less crowded, and the Analysis panes fill a phone screen. A new Customize page holds the
  look settings. The bot is unchanged (0.17.29).

## 0.17.29 (2026-12-04 6:45 PM)

- **A stronger Expert on boards other than 9×9 (bot 0.17.29).** Two fixes to how it values fences:
  - With many fences, a fence it could place no longer counts for more than the same fence placed, and a fence
    across its own path no longer raises its score. On 15×15 it read 100% after blocking itself while behind; now 5%.
  - Spare fences count only while they can still lengthen your path. Once your route is sealed they count for
    nothing, so it stops showing 50-80% while several steps behind.
  - Against the old Expert on 7×7 Control the center with 10 fences it won 8 of 12. The win % now tracks the race.

## 0.17.28 (2026-12-04 6:13 PM)

- **The analysis graph no longer copies the result back to move 1.** A best move used to hand back the chance after it
  however big the change, so a game where every move was the search's pick read 99% from the start. Now only changes
  up to 15 points are smoothed. A bigger one stays on the move and is flagged ⚑, a search miss: the search's own
  pick that a later, deeper look says lost those points. The accuracy line counts them per side.

## 0.17.27 (2026-12-04 5:00 PM)

- **Touch and mouse each work their own way.** On a touchscreen laptop, a mouse click moves at once and a finger tap
  previews the move and waits for Confirm. Before, the first tap switched everything to Confirm until a reload.
- **A reload keeps your game.** Refreshing the page reopens the game in progress instead of the start screen.

## 0.17.26 (2026-12-04 4:48 PM)

- **Size slider for game modes.** Each game mode has one Size slider from 5×5 to 19×19 instead of two dropdowns.
  Untick Square to set width and height with a slider each. The picture updates as you drag.

## 0.17.25 (2026-12-04 4:38 PM)

- **Game modes.** In Maps, the Default tab is now Game modes: Standard (first to the far side) and Control the
  center (first to the center square). Each has its own width and height, from 5 to 19, and nothing gets saved as a
  map. Standard at 9 by 9 is the classic board.
- **Corner run moved to Public,** at the top of the list. Two lanes, Center box and Zigzag are gone from the app.

## 0.17.24 (2026-12-04 4:19 PM)

- **Beat the bot always plays Expert,** whatever level is picked in New game, so every win there counts against
  the strongest bot.

## 0.17.23 (2026-12-04 2:23 PM)

- **A Beat the bot link.** champagnej.github.io/quoridor-ai/#beat opens the map editor on a blank map. Save the map
  and New game says to tap Beat the bot.
- **Your Beat the bot record.** Saved games mark Beat the bot games, and the About sheet shows how many you won.
  `node harness/beat-the-bot-wins.js` lists every player's Beat the bot wins from the pulled games.

## 0.17.22 (2026-12-04 1:49 PM)

- **Bot picks is now called Beat the bot.** Same mode: you design the map and set any head start, the bot picks
  its side, and you try to beat it.

## 0.17.21 (2026-12-04 1:47 PM)

- **Bot picks.** A third button in New game lets the bot choose. It looks at all four ways to start (your pawn on
  either end, moving first or second) with your map, fences and head start, and takes the one it thinks it wins most.
  The status line says what it picked and how sure it is. It's a test you can run on the bot: design a map, let it
  pick, and if you still win, that game shows where the bot went wrong. Those games are marked in your records.

## 0.17.20 (2026-12-04 1:16 PM)

- **Proven results stay on the graph.** A position the waiting-game solver proved is no longer overwritten by the
  graph's look back from the end, so a game you were proven to be losing no longer shows 100% the whole way.

## 0.17.19 (2026-12-04 1:02 PM)

- **Strong and Expert play waiting games right.** When the pawns face off and only harmless fences are left, they
  now play the exact winning fence instead of guessing. From the won positions in your 11x5 game, the new Expert
  beat the old one 20 games out of 20.
- **"Moves ahead" agrees with the win chance.** "Even" only shows between 40% and 60%. Above 50% it never says
  behind, below 50% never ahead, and when the two disagree it says "1+ moves ahead" (or behind).

## 0.17.18 (2026-12-04 12:48 PM)

- **Where a waiting game was lost, proven.** When both routes are locked and the game turns into a waiting game (zugzwang
  with fences), the analysis now solves it exactly in milliseconds. It shows a line like "Lost by you at 39. va11 ·
  hc2 or vc3 kept it · the lead changed 7 times". Tap it to go to the position before the move.
- **The graph shows the real swings** in those positions (100% or 0%) instead of a flat 50%, and each move that
  changed who wins gets ??.

## 0.17.17 (2026-12-04 11:59 AM)

- **Explore your own lines, like lichess.** On the analysis board you can play any move or fence. It starts a
  side line, shown under the move it replaces, and lines inside lines show in brackets. Click any move in a bot
  line to play the line up to that move. Each side-line position gets its own search, and Back to game returns.
- **Fairer ?! ? ?? marks.** A move is marked only when the same search found a clearly better move at that point,
  so a lost position no longer pins the loss on whichever move came last.
- **Infinite shows its own win chance** next to its depth, and no longer changes the graph. The graph compares
  every move at the same depth.

## 0.17.16 (2026-12-04 11:45 AM)

- **The win chance and the graph always match.** With Infinite on, the summary used to show the fresh search's
  number while the graph showed the settled one. Now both show the settled chance, and Infinite's deeper result
  feeds into it.

## 0.17.15 (2026-12-04 11:35 AM)

- **Accuracy on the analysis board**: a line under the graph shows how well you and the bot played, like
  "You 97% · 1?!  Bot 91% · 3?! 1? 1??". A move costs nothing if it was as good as the best one, and more the more
  win chance it gave away. Tap a side to jump to its worst move.
- **Your own maps show in the Public tab**, marked "in My maps". Before, maps you already had were hidden there.
- **Each game saves which bot version played it**, so games can be grouped by bot when it gets tuned.

## 0.17.14 (2026-12-04 11:06 AM)

- **Your lead in moves now counts fences.** The bot gives whoever is behind a few free moves and checks again,
  until the game is about even, like "3 moves behind". It's worked out while it's your turn, so it never slows
  the bot, and the race count shows until it's ready. On the analysis board each position gets its own.
- **The line under your name is shorter**, like "3 behind · 12%", so it stays on one line. Hold or hover for
  the full wording.

## 0.17.13 (2026-12-04 10:59 AM)

- **The race count plays the walk out with real pawn moves**, so jumps count. Before, a jump near the end
  could turn "1 move ahead" into a loss.

## 0.17.12 (2026-12-04 10:56 AM)

- **The lead in moves is now the real race count**: how many moves ahead or behind you'd finish if both pawns
  just walked from here, like "Race: 3 moves behind · 0% to win". It leaves fences out, and the win chance next
  to it still counts them. 0.17.11 read the lead off the win chance and could say "10+ moves behind" when you
  were 3 behind.

## 0.17.11 (2026-12-04 10:38 AM)

- **Win chances also show as a lead in moves**, like "4 moves behind · 10% to win", in play and on the
  analysis board. It is the same estimate in other units: a 10% chance is what the bot would give a pawn about
  4 steps behind in a plain race.

## 0.17.10 (2026-12-04 3:59 AM)

- **The bot understands when a path can't be blocked any more.** On bigger maps with lots of fences on both sides,
  it stops building your tunnel for you. When one player has a big pile of fences, the win chance now
  depends on how much the fences can still slow the other pawn down.

## 0.17.9 (2026-12-04 12:19 AM)

- **The analysis board works backward from the end of the game**, so each win chance and mark is final when it
  appears. The graph fills in from the right.

## 0.17.8 (2026-12-04 12:17 AM)

- **Playing the best move no longer lowers your win chance on the analysis board.** Each position's search is
  corrected by the searches after it, so the graph stays level through good moves and drops, with its ?! ? ??
  mark, where the real mistake was. Infinite analysis still shows its own fresh number.

## 0.17.7 (2026-12-04 12:06 AM)

- **Each best-move line shows how much of the search it got**, like "61% of search". Lines are ranked by that,
  the way the bot picks its own move, so a line below can show a slightly higher win chance from fewer looks.
- **Infinite analysis shows its depth**, how many moves ahead its main line reaches, and its lines grow longer
  the longer you leave it on a position.

## 0.17.6 (2026-12-04 12:03 AM)

- **Infinite analysis.** Turn on Infinite on the analysis board and the bot keeps thinking about the position on
  the board, deeper and deeper, and updates the win chance, best move and lines as it goes. It follows you as
  you step through the game or a line, and stops when it reaches what your device's memory allows.

## 0.17.5 (2026-12-03 11:55 PM)

- **Expert fights to delay you when it knows it is losing.** It will use fences to make you take the long way
  when it can still finish about as close.

## 0.17.4 (2026-12-03 11:52 PM)

- **Public maps.** The map list has a new Public tab with maps other players made public, so a map you
  made on your computer can be played on your phone. Maps are public unless you turn off the Public switch
  in the map editor. Playing a public map keeps a private copy in My maps.

## 0.17.3 (2026-12-03 11:33 PM)

- **The bot moves faster once it knows it has no chance**, on every level including Expert. In a lost game it
  now takes well under half a second a move instead of 1 to 2 seconds.

## 0.17.2 (2026-12-03 11:28 PM)

- **The bot moves faster once it's out of fences.** With only a few pawn steps to choose from, it now takes about
  a third of a second instead of up to 3 seconds on big boards, and picks the same moves.

## 0.17.1 (2026-12-03 11:20 PM)

- **Best moves on the analysis board.** Turn on Best moves to see the bot's top pawn moves and fences. Tap a line
  under the board to see its win chance and step through what the bot expects next.

## 0.17.0 (2026-12-03 11:09 PM)

- **The stronger bot now plays every map size.** See your chance to win during play and open the analysis
  board after any game.
- **Map editor: changing the width or height no longer adds goal squares.** Goals you placed stay where they fit,
  and goals you erased stay erased. Full goal rows still stretch with the board.

## 0.16.8 (2026-12-03 10:52 PM)

- **Resign is press twice, no popup.** The first press turns the button red, and a second press within 3 seconds
  resigns. Delete in the map editor works the same way.
- **New game resigns the game in progress**, so unfinished games no longer pile up. Games left open before this
  version are closed as resignations once.

## 0.16.7 (2026-12-03 10:48 PM)

- **Make rectangular maps.** Set the width and height separately in the map editor, then save, share or play your map.

## 0.16.6 (2026-12-03 10:41 PM)

- **⋯ on one of your maps opens the map editor,** where you can change, share or delete it. Delete is at the
  bottom of the editor.

## 0.16.5 (2026-12-03 10:35 PM)

- **Map and head-start games show how many steps the game was won by again**, like standard games. It counts
  barriers and custom goal squares.

## 0.16.4 (2026-12-03 10:30 PM)

- **Map editor: press and drag to paint.** One drag places a row of barriers, goal squares or fences, or erases
  them, and Undo takes back the whole drag.
- **The map editor's board no longer runs under the scrollbar** on big maps.

## 0.16.3 (2026-12-03 8:55 PM)

- **Standard is one tap away.** The Map row on the New game card is now Standard | Maps…, so you can switch
  back to the normal board from any map in one tap.

## 0.16.2 (2026-12-03 8:54 PM)

- **Each map in the list has just Play and a ⋯ button.** Tap ⋯ to edit, share or delete one of your maps.

## 0.16.1 (2026-12-03 8:52 PM)

- **The map list shows a small picture of each map,** so you can see its barriers, goals and fences before you play.
- **The map list is now part of the New game card** instead of a separate window. Back returns to the card.

## 0.16.0 (2026-12-03 8:28 PM)

- **Expert now plays every 9×9 map.** All levels use the stronger bot on these maps, including ones with
  barriers and custom goals. You can see its win chance as you play and use the analysis board after the game.

## 0.15.11 (2026-12-03 8:26 PM)

- **A head start is now extra moves.** You +2 means you move three times in a row at the start, steps or fences,
  your choice. The bot uses its extra moves the same way. Before, a head start just moved the pawn forward.

## 0.15.10 (2026-12-03 8:21 PM)

- **My maps and Default maps are separate pages** in the map list. It opens on My maps once you have saved one.

## 0.15.9 (2026-12-03 8:19 PM)

- **The map list's second section is now called Default maps.**

## 0.15.8 (2026-12-03 8:13 PM)

- **Expert spends its fences once it is truly lost.** It used to count every spare fence as worth almost two
  steps, so a lost Expert kept its fences instead of using them to slow you down. Below a 3% chance to win, spare
  fences now count for nothing. Normal games play the same.

## 0.15.7 (2026-12-03 8:11 PM)

- **The win chance shows again on maps the classic bot plays.** It is what that bot believes, and it can be far off.

## 0.15.6 (2026-12-03 8:02 PM)

- **Fences can run along barriers.** Before, a fence couldn't touch a barrier square, so a gap between two
  barriers could never be closed. A switch in the map editor turns the old rule back on for a map.

## 0.15.5 (2026-12-03 7:58 PM)

- **Give yourself or the bot a head start.** Use the new-game slider to start up to four steps closer
  to the goal, on the standard board or a map. Head-start games are unrated.

## 0.15.4 (2026-12-03 7:56 PM)

- **Your maps are safer.** The map list has a My maps section at the top. A saved map is never dropped, even one a
  later version can't open, and a backup copy is sent with your games. The browser is asked to keep this site's data.
- Maps played by the classic bot show no win chance again. Its numbers were far off.

## 0.15.3 (2026-12-03 7:53 PM)

- **Undo and Redo in the map editor.** They cover squares, fences, size and the starting-fence sliders.
  The Default goals button is gone.

## 0.15.2 (2026-12-03 7:49 PM)

- **Win chance shows on every map.** Maps played by the classic bot never showed it, even with the setting on.

## 0.15.1 (2026-12-03 7:40 PM)

- **No more Map side picker.** A map plays as drawn, from its bottom end. Light or Dark still picks who
  moves first. To play the other end, edit the map.

## 0.15.0 (2026-12-03 7:24 PM)

- **Build maps from 5×5 to 19×19.** Add barrier squares that pawns can't enter and pick the squares
  each side needs to reach. Try Corner run, a new 7×7 starter map.
- Play and share the new maps at every level. Custom sizes, barriers and goal sets use the classic bot.
  The analysis board is available on standard-size maps with the original goal rows and open squares.
- **Starting fences are sliders**, from 0 to 20 with unlimited at the far right, on the new-game card and in the
  map editor.

## 0.14.2 (2026-12-03 7:06 PM)

- **Expert keeps fighting in lost games.** When a game looked lost, every move scored about the same, so Expert played
  almost at random, often walls that did nothing. Now it also counts how many steps it wins or loses by. Behind, it
  keeps walling your best path and loses by less. Ahead, it plays for a bigger win. Against the previous Expert at
  phone speed it won 114 of 200 games, with the same think time.

## 0.14.1 (2026-12-03 6:25 PM)

- **Get back to your game from the new-game card.** It has a close button at the top, and a tap outside the card
  also returns to the game. Before, the only way back was a button at the bottom that a phone screen could hide.
- **Continue an unfinished game.** About lists it with a Continue button, and undo still goes back through the
  whole game.

## 0.14.0 (2026-12-03 5:10 PM)

- **Make and share custom maps.** Place permanent fences, choose each start square and fence count, or pick one
  of three starter maps. Open a shared link to save the map in your browser.
- Play either side of a map against any bot level. Map games are saved with the map and side, and left out of
  level ratings and average win margins. The analysis board replays them on the side you played.

## 0.13.0 (2026-12-03 4:56 PM)

- **Analyze your games against the bot.** Open a finished game from its result card or pick a saved game in About.
  Step through the moves, see your win chance and where either side lost ground, and preview Expert's best move.
  Analysis starts with 2,000 searches per position, then refines the estimates with 20,000. Moves are written like
  thequoridor.com's: a step is the square it lands on (e2), a fence is h or v plus its top-left square (he3). On your
  12/01 Expert win, the graph shows your chance rising from 50% to 77% over plies 13-16, where the bot lost the game.
- **Play any older version.** About lists every published version, and each one stays playable at its own address
  (v/0.11.5/ and so on), with its own bot, so you can compare them.

## 0.12.0 (2026-12-03 4:40 PM)

- **Odds games: pick how many fences you and the bot start with.** The new-game card has two pickers, You and
  Bot, from 0 to 20 or unlimited (∞). A weaker player can take extra fences, or take the bot's away, and still
  play Expert. Your choice is remembered for the next game. Unlimited is stored as 100 and shown as ∞.
- The bot's evaluation never trained past 10 fences, so it treats any count above 10 as 10. Self-play from 0 vs
  ∞, ∞ vs 0, 20 vs 3, 0 vs 0 and ∞ vs ∞ all play to a legal finish.
- Odds games are saved with their fences, and they are left out of the level ratings (`harness/tune-levels.js`)
  and the average win margin in About, since they are not standard games.
- Not in this version: other kinds of odds (starting rows ahead, two moves at the start) and odds that adjust
  themselves until you win about half your games. Both are in TODO 10 in the projects hub.

## 0.11.12 (2026-12-03 4:25 PM)

- **Expert sees what fences in hand are worth.** In your 7-step win on 12/01 you split the board into two lanes
  and saved 4 fences that added 12 steps to Expert's path at the end. Expert had spent 9 of its 10 by move 34,
  because its evaluation could not see what a saved fence could still do. The evaluation now gets that as an
  input: for each side, how many steps its best fence, and its best 3 fences in a row, could add to the other's
  path, plus how many fences each side has left. At move 12 of that game, the old Expert played the fence that
  lost in 6 of 6 tries at 32,000 searches. The new one finds the winning fence (horizontal at 2,2) in 6 of 6.
- **At phone speed, it beat the old Expert in 64% of games.** Measured (`harness/phone-match.js`, every time limit divided by 39): the new Expert beat
  the 0.11.11 Expert in 133 of 208 games (64%, 95% range 57-71%), about evenly with either color, and 65 of 96 on
  a second set of openings. A net retrained on the same games without the new inputs won only 27 of 96, so the
  gain comes from the inputs. Each search costs more, so it does about 40% fewer, and an average move takes 2.4 s
  instead of 2.2 s. The 5 s cap is unchanged.

## 0.11.11 (2026-12-01 3:56 PM)

- **The bot no longer wastes fences once it is winning.** In a game it had already won, Expert put a fence in a
  dead-end pocket that changed neither player's path. Now, once its win is nearly sure (95%), a fence that adds
  nothing to your path gives way to a step toward its goal, and a fence that adds 2 or more steps wins over a step.
  Before that point it plays exactly as before, since a broader version that also overrode fences in close games
  leaned worse in tests. At phone speed it won 38 of 60 against Strong (the old Expert won 34 of 59), and from 20
  near-won positions it won by the same margin as before (+0.1 steps, ±1.1).
- **About shows how much the bot beats you by.** Next to the saved-games count, the average number of steps
  you still needed when each level beat you.

## 0.11.10 (2026-12-01 3:06 PM)

- **Games played on the live site are saved online.** Each browser gets a random guest id (no name, no sign-in),
  and its games go to a small Cloudflare server (`server/`), so they can be studied like local games. Games
  played before this version and never sent go up the first time the new version opens. "Send my games" in About
  turns it off. `node harness/pull-games.js` brings them down to `games/remote/`.

## 0.11.9 (2026-12-01 2:50 PM)

- **Your chance to win, as the bot sees it.** Turn it on in About, under Settings. It shows next to "You" after
  each bot move that searched, and it follows undo and redo. It is off by default.

## 0.11.8 (2026-12-01 2:46 PM)

- **Impossible fences can no longer be picked.** A fence that would cut either pawn off from its goal shows no
  preview and ignores taps, instead of showing an error after Confirm.

## 0.11.7 (2026-12-01 1:44 PM)

- **Slow-device note.** The page times the bot for about a second when it opens. Below 10,000 positions a second,
  the new-game card says Strong and Expert play weaker on this device. Each saved game keeps the measured speed.

## 0.11.6 (2026-12-01)

- **Quick opening.** Every level steps straight forward at once for its first three moves, until someone places a
  wall. A deep search makes the same move in 238 of 240 of these positions.
- Expert searches about 4% faster on phones without a JIT.
- Fixed the win-margin search, which could count a blocked opponent as an endless win.

## 0.11.5 (2026-12-01 11:55 AM)

- **Expert uses your whole turn on slow phones.** It keeps thinking while you think, for up to 10 s or 100,000
  positions. It also looks at 32,000 positions or more before it moves, waiting up to 5 s if the phone is slow.
  At the speed of a phone without a JIT, it won 62 of 96 games against the old Expert.
- Moves are ranked for the search about 30% faster on a laptop, with the same search.

## 0.11.4 (2026-12-01)

- **Resign button**, next to Undo and Redo. It asks first, and the saved game is marked as resigned.

## 0.11.3 (2026-12-01)

- **Strong and Expert win by as many steps as they can.** Once the win is forced, the bot picks the line that leaves
  you furthest from your goal. The result card shows the margin, such as "Expert AI wins by 6 steps".

## 0.11.0 to 0.11.2 (2026-12-01)

- **Expert and Strong think on your turn**, and Expert keeps what it found when you undo.
- Both stop early once the best move can't change.
- Both have a minimum search, so they stay strong on slow phones. Strong stays quicker than Expert.
- A speed check page (`bench.html`) to compare a phone with a laptop.

## 0.10.0 (2026-12-01)

- **New layout.** One new-game card, player strips with walls left, tinted goal rows.
- The result card asks how hard the level felt (1-5), saved with the game.
- "Export my games" in About.
- Redo steps to your next turn.

## 0.9.1 and earlier

See the git history and the README.
