-- Online play (labs, 2026-12-06): friend links, live games with clocks, correspondence games.
-- Additive only: one new table and its indexes. Existing tables are not touched, and rows here are never deleted.
CREATE TABLE IF NOT EXISTS online_games (
    id           TEXT PRIMARY KEY,   -- 10 random characters, the one in the friend link
    kind         TEXT NOT NULL,      -- 'live' or 'corr'
    time         TEXT NOT NULL,      -- the preset: '3+2', '5+3', '10+5' (minutes + seconds a move), '1d', '3d' (days a move)
    settings     TEXT NOT NULL,      -- JSON {fences, map, headStart}: what builds the game
    white        TEXT,               -- the guest id in each seat (never sent to a browser)
    black        TEXT,
    white_name   TEXT,
    black_name   TEXT,
    status       TEXT NOT NULL,      -- 'waiting' (nobody joined), 'playing', 'finished', 'cancelled'
    moves        TEXT NOT NULL,      -- JSON array of moves, in White's view of the board
    clock_w      INTEGER,            -- live games: milliseconds left as of turn_started
    clock_b      INTEGER,
    turn         INTEGER NOT NULL,   -- 0 White to move, 1 Black
    turn_started INTEGER,            -- server time (ms) the side to move started
    deadline     INTEGER,            -- correspondence games: server time (ms) the side to move runs out
    winner       INTEGER,            -- 0 White, 1 Black
    reason       TEXT,               -- 'goal', 'time' or 'resign'
    seq          INTEGER NOT NULL,   -- goes up on every change, so a stale request is refused
    created      INTEGER NOT NULL,
    updated      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS online_white ON online_games (white, updated);
CREATE INDEX IF NOT EXISTS online_black ON online_games (black, updated);
CREATE INDEX IF NOT EXISTS online_created ON online_games (created);
