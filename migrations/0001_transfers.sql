CREATE TABLE transfers (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  amount_idr INTEGER NOT NULL CHECK (amount_idr > 0),
  recipient TEXT NOT NULL,
  transferred_on TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (owner_id, request_id)
) STRICT;

CREATE INDEX transfers_owner_date ON transfers (owner_id, transferred_on DESC, id DESC);

CREATE TABLE proof_uploads (
  token_hash TEXT PRIMARY KEY NOT NULL,
  transfer_id TEXT NOT NULL REFERENCES transfers (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT;

CREATE INDEX proof_uploads_expiry ON proof_uploads (expires_at);
