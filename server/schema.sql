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
