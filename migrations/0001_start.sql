CREATE TABLE users (
  id TEXT PRIMARY KEY,
  github_id INTEGER NOT NULL UNIQUE,
  login TEXT NOT NULL,
  name TEXT,
  avatar TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE TABLE user_rooms (
  user_id TEXT NOT NULL REFERENCES users (id),
  room_id TEXT NOT NULL,
  key TEXT NOT NULL,
  role TEXT NOT NULL,
  title TEXT NOT NULL,
  language TEXT NOT NULL,
  opened_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, room_id)
);
CREATE TABLE replays (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE TABLE daily (
  day TEXT NOT NULL,
  what TEXT NOT NULL,
  uses INTEGER NOT NULL,
  PRIMARY KEY (day, what)
);
