# Online play (labs): how it works and how to deploy it

Built 2026-12-06 on branch `night-online`. Nothing here is deployed. It all sits behind `?labs=1`.

## What it does

- New game > **Online** > pick a time > **Get a link for a friend**. The link is `<site>/?labs=1#online=<10 characters>`.
- The friend opens it and takes the free seat. The creator's seat (White or Black) is random.
- The board settings on New game (map, size, fences, head start) are the game.
- **Live** presets: 3+2, 5+3, 10+5 (minutes, plus seconds added per move). A player who runs out of time loses.
  Each side's first move has 60 seconds and does not use the clock, so a late tap costs nothing.
- **Correspondence** presets: 1 day or 3 days per move. A player who lets the days run out loses.
- Moves are checked on the server with the app's own rules code. The server refuses an illegal move, a move out of
  turn, and a move on an out-of-date board.
- A refresh or a dropped connection resumes the game. The page keeps asking the server until it is back.
- No win %, no takebacks, no analysis during the game. Analysis opens when the game is over.
- Unfinished games wait in New game > Online > "Your online games" (your move first).
- A finished game is saved like any other, as a two-player game with `online: {id, kind, time, seat, names, reason}`.
  `reason` is `goal`, `time` or `resign`.

## Why polling and D1, not a Durable Object

I picked **plain request and reply on the existing Pages Function and D1**, with the browser asking for news.

- It needs no new infrastructure: no second Worker, no Durable Object binding, no new paid feature.
  Deploying is the same `wrangler pages deploy` he already runs, plus one table.
- It works for correspondence as it is, and for live play it is good enough at this size.
- A Durable Object with WebSockets would push moves instantly and give exact clocks, but it needs a separate Worker,
  a binding and a migration, and Cloudflare's free plan only allows the SQLite-backed kind of Durable Object.
  That is a bigger change and not worth it before anyone has played a game.

How the polling behaves (numbers are from the code, unmeasured on the live service):

- A live game asks once a second on the opponent's turn and every 2.5 seconds on yours. A hidden tab asks every 5 seconds.
- A correspondence game asks every 20 seconds while the page is open, and every 2 minutes in a hidden tab.
- Each ask is one primary-key read of one row. If nothing changed, the reply is a few bytes.
- A move is one read, one rules replay and one write. The replay of a 300-move game took under 1 ms in Node.
- Clocks are kept on the server and counted down on each page between asks. There is no lag compensation, so a slow
  connection loses a fraction of a second per move. At 5+3 or 10+5 that is fine. At 3+2 on a bad phone link it is felt.
- Time is judged when somebody asks (no timer on the server). A flagged player loses on the next ask from either side.

Free tier limits to watch (Cloudflare's published free numbers, unchecked against his account):
Workers requests 100,000 a day, D1 5 million rows read and 100,000 rows written a day.
Two players in a live game make about 150 requests a minute together, so the request limit allows about 650 minutes
of live play a day across everyone. Fine for testers. If it ever gets crowded, the first fix is the Workers Paid plan
(about $5 a month, 10 million requests), and the real fix is a Durable Object per game. The client talks to the server
only through `OnlineGames.api()` and `poll()` in `src/js/online.js`, so swapping the transport touches one class.

## Safety

- Guest ids (the per-browser id that also opens a player's saved games) are only read from request bodies. They are
  never sent back or put in a link. The other player sees a name and a seat.
- Nothing is deleted. A game that ends, is cancelled (the creator pressed Abort before anyone joined) or is abandoned keeps
  its row. The only table change is a new table, `online_games`. `games`, `maps` and `map_archive` are untouched.
- Limits that only refuse new data: 20 games waiting for a friend per player, 30 new games a minute site-wide,
  20,000 online games, 1,200 moves a game. The per-player limit alone can't stop a script, since the browser picks its
  own guest id. The site-wide limits keep a loop from filling the database that game and map uploads share.
- The endpoint is public whether or not `?labs=1` is on. A script that only polls can still use up the free plan's
  daily requests, which the uploads share. Optional, in the Cloudflare dashboard: one rate-limiting rule (the free
  plan allows one) on `/api/online/`, for example 120 requests a minute per IP.
- Speed: replaying a 1,200-move 19x19 game with 40 fences takes 0.16 ms on this laptop (12/6), far under the free
  plan's ~10 ms of CPU per request.
- A database error gives a readable reply with the CORS headers, not a bare Cloudflare 500.

## Deploy steps (he runs these, from the repo's `server/` folder)

1. Merge `night-online`.
2. Create the table on the live database. This is additive (`CREATE TABLE IF NOT EXISTS`), so it is safe to run twice:
   `npx.cmd --yes wrangler@4.160.1 d1 execute quoridor-games --remote --file=migrations/0001_online.sql`
3. Deploy the function (this also bundles `server/lib/`):
   `npx.cmd --yes wrangler@4.160.1 pages deploy public --project-name quoridor-games --branch main`
4. Deploy the site (the usual GitHub Pages push) so `src/js/online.js` and the New game changes go live.
5. Try it: open `https://champagnej.github.io/quoridor-ai/?labs=1` on two devices, New game > Online.

Order matters a little: do 2 before 3, so the function never runs without its table. Steps 3 and 4 can go either
way, since an old site never calls the new routes and the new site only shows Online under `?labs=1`.

If the rules in `src/js/game.js` or `maps.js` change, run `node server/build-rules.js` and redeploy the function.
`tests/online-server.test.js` fails if the generated `server/lib/rules.gen.mjs` is out of date, so it can't be forgotten.

## Trying it on this computer (what I did)

The installed wrangler 4.160.1 could not start the local runtime with `compatibility_date = "2026-11-30"`, so local runs
need `--compatibility-date=2026-11-17` on the command line. The file is unchanged.

```
cd server
npx.cmd --yes wrangler@4.160.1 d1 execute quoridor-games --local --persist-to <dir> --file=schema.sql
npx.cmd --yes wrangler@4.160.1 pages dev ../src --port 8795 --ip 127.0.0.1 --persist-to <dir> --d1=DB=93b1a5c4-c2ae-440f-abc3-e8007a344c46 --compatibility-date=2026-11-17
```

That serves the app and the API on one origin (the app finds the API by pinging `api/ping`). Open
`http://localhost:8795/?labs=1` and `http://127.0.0.1:8795/?labs=1` as two players: the two origins have separate
storage, so they are two guests. Both are local only: games are never uploaded to the live site that way.
Use `--d1=DB` alone and the server binds an empty database of its own, and every call fails with "no such table".

## Known gaps

- No push notification or email when it is your move in a correspondence game. You see it when you open New game > Online.
- No rematch button, no draw or takeback offers, no spectators, no chat.
- Leaving a live game (starting another game) does not resign it. Its clock keeps running and it will be lost on time.
- A game nobody joins stays `waiting` until the creator cancels it. It is never deleted.
- Names are not unique. Two players with the same name both show it. A player with no name shows as "Guest".
- If the server refuses a move the page already showed, it rebuilds from the server's line and says so.
