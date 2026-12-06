CREATE TABLE IF NOT EXISTS shortcut_tokens (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, label TEXT NOT NULL,
 digest TEXT NOT NULL UNIQUE, scopes TEXT NOT NULL,
 created INTEGER NOT NULL, expires INTEGER NOT NULL, revoked INTEGER
);
CREATE TABLE IF NOT EXISTS shortcut_jobs (
 id TEXT PRIMARY KEY, token_id TEXT NOT NULL, owner TEXT NOT NULL,
 action TEXT NOT NULL, payload TEXT NOT NULL, idem TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL,
 expires INTEGER NOT NULL, claimed INTEGER, result TEXT,
 UNIQUE(token_id, idem)
);
CREATE INDEX IF NOT EXISTS shortcut_jobs_pending ON shortcut_jobs(state,created);
CREATE TABLE IF NOT EXISTS shortcut_bridge (
 id INTEGER PRIMARY KEY CHECK(id=1), updated INTEGER NOT NULL, capabilities TEXT NOT NULL
);
