// SQLite store shared by every agent: memories, objectives, tasks, traces,
// consensus votes, approvals and learned-skill candidates.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { dbPath } from './config.mjs';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS memories (
  id               INTEGER PRIMARY KEY,
  namespace        TEXT    NOT NULL DEFAULT 'global',
  key              TEXT    NOT NULL,
  content          TEXT    NOT NULL,
  tags             TEXT    NOT NULL DEFAULT '',
  importance       REAL    NOT NULL DEFAULT 0.5,
  pinned           INTEGER NOT NULL DEFAULT 0,
  half_life_days   REAL    NOT NULL DEFAULT 14,
  source_agent     TEXT,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  last_accessed_at INTEGER NOT NULL,
  access_count     INTEGER NOT NULL DEFAULT 0,
  UNIQUE (namespace, key)
);

CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  key, content, tags, content='memories', content_rowid='id'
);
CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, key, content, tags) VALUES (new.id, new.key, new.content, new.tags);
END;
CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, key, content, tags) VALUES ('delete', old.id, old.key, old.content, old.tags);
END;
CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE OF key, content, tags ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, key, content, tags) VALUES ('delete', old.id, old.key, old.content, old.tags);
  INSERT INTO memories_fts(rowid, key, content, tags) VALUES (new.id, new.key, new.content, new.tags);
END;

CREATE TABLE IF NOT EXISTS objectives (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'active',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id           TEXT PRIMARY KEY,
  objective_id TEXT REFERENCES objectives(id) ON DELETE SET NULL,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  agent        TEXT,
  status       TEXT NOT NULL DEFAULT 'pending',
  depends_on   TEXT NOT NULL DEFAULT '[]',
  result       TEXT,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS traces (
  id         INTEGER PRIMARY KEY,
  session_id TEXT,
  agent      TEXT,
  event      TEXT NOT NULL,
  tool_name  TEXT,
  signature  TEXT,
  summary    TEXT,
  success    INTEGER,
  ts         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS traces_session ON traces(session_id, id);

CREATE TABLE IF NOT EXISTS proposals (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  ref        TEXT,
  voters     INTEGER NOT NULL,
  status     TEXT NOT NULL DEFAULT 'open',
  outcome    TEXT,
  created_at INTEGER NOT NULL,
  closed_at  INTEGER
);

CREATE TABLE IF NOT EXISTS votes (
  id          INTEGER PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  voter       TEXT NOT NULL,
  lens        TEXT,
  verdict     TEXT NOT NULL CHECK (verdict IN ('approve', 'reject')),
  confidence  REAL NOT NULL DEFAULT 0.5,
  critical    INTEGER NOT NULL DEFAULT 0,
  rationale   TEXT NOT NULL DEFAULT '',
  ts          INTEGER NOT NULL,
  UNIQUE (proposal_id, voter)
);

CREATE TABLE IF NOT EXISTS approvals (
  id           TEXT PRIMARY KEY,
  action       TEXT NOT NULL,
  details      TEXT NOT NULL DEFAULT '',
  requested_by TEXT,
  status       TEXT NOT NULL DEFAULT 'pending',
  decided_by   TEXT,
  created_at   INTEGER NOT NULL,
  decided_at   INTEGER,
  notified     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS skill_candidates (
  signature   TEXT PRIMARY KEY,
  sessions    INTEGER NOT NULL,
  occurrences INTEGER NOT NULL,
  draft_path  TEXT,
  status      TEXT NOT NULL DEFAULT 'draft',
  updated_at  INTEGER NOT NULL
);
`;

const handles = new Map();

export function openDb(path = dbPath()) {
  if (handles.has(path)) return handles.get(path);
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  handles.set(path, db);
  return db;
}

export function closeDb(path = dbPath()) {
  const db = handles.get(path);
  if (db) {
    db.close();
    handles.delete(path);
  }
}

export const now = () => Date.now();

export function newId(prefix) {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}${rand}`;
}

export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
