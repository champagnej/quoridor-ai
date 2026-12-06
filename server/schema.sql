-- One row per game. The newest copy of a game wins (seq goes up on every save in the browser).
CREATE TABLE IF NOT EXISTS games (
    guest    TEXT NOT NULL,  -- random id kept in the player's browser (no name, no sign-in)
    id       TEXT NOT NULL,  -- the game's own id from recorder.js
    seq      INTEGER NOT NULL,
    app      TEXT,
    level    TEXT,
    result   TEXT,
    plies    INTEGER,
    body     TEXT NOT NULL,  -- the game record as JSON
    received TEXT NOT NULL,  -- server time of the latest copy (ISO)
    PRIMARY KEY (guest, id)
);
CREATE INDEX IF NOT EXISTS games_received ON games (received);

-- Public maps (2026-12-04): each guest's maps marked Public in the map editor, replaced as a set on every change.
CREATE TABLE IF NOT EXISTS maps (
    guest   TEXT NOT NULL,
    id      TEXT NOT NULL,  -- the map's id in that browser
    body    TEXT NOT NULL,  -- the map as JSON (maps.js format)
    updated TEXT NOT NULL,  -- server time the map last changed (ISO)
    PRIMARY KEY (guest, id)
);
CREATE INDEX IF NOT EXISTS maps_updated ON maps (updated);

-- Every version of every map any browser has sent, public or private (2026-12-05, his ask: "make sure any map
-- created never gets deleted"). Rows are only ever added: one per distinct map body per guest and map id.
CREATE TABLE IF NOT EXISTS map_archive (
    guest    TEXT NOT NULL,
    id       TEXT NOT NULL,     -- the map's id in that browser
    hash     TEXT NOT NULL,     -- SHA-256 of body, so an unchanged map isn't stored twice
    body     TEXT NOT NULL,     -- the map as JSON (maps.js format)
    private  INTEGER NOT NULL,  -- 1 if the player had it set to private when it was sent
    received TEXT NOT NULL,     -- server time this version first arrived (ISO)
    PRIMARY KEY (guest, id, hash)
);

-- Online play (labs, 2026-12-06): also in migrations/0001_online.sql, which is the one to apply.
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
