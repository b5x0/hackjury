import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  submissions_open INTEGER NOT NULL DEFAULT 1,
  judging_open INTEGER NOT NULL DEFAULT 1,
  published INTEGER NOT NULL DEFAULT 0,
  adjust INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS criteria (
  id INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  max INTEGER NOT NULL CHECK (max > 0),
  weight REAL NOT NULL CHECK (weight > 0)
);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  team TEXT NOT NULL,
  members TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  repo_url TEXT NOT NULL DEFAULT '',
  demo_url TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS judges (
  id INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ballots (
  judge_id INTEGER NOT NULL REFERENCES judges(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  scores TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (judge_id, project_id)
);
-- Which projects a judge scores. A judge with no rows here scores all of them.
CREATE TABLE IF NOT EXISTS assignments (
  judge_id INTEGER NOT NULL REFERENCES judges(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  PRIMARY KEY (judge_id, project_id)
);
CREATE INDEX IF NOT EXISTS assignments_project ON assignments(project_id);
CREATE INDEX IF NOT EXISTS projects_event ON projects(event_id);
CREATE INDEX IF NOT EXISTS judges_event ON judges(event_id);
CREATE INDEX IF NOT EXISTS ballots_project ON ballots(project_id);
`;

// Columns added since 0.2. CREATE TABLE IF NOT EXISTS never adds them, so both
// new and existing databases get them here.
const NEW_COLUMNS = [
  // UTC epoch milliseconds, or NULL for no deadline.
  ['events', 'deadline', 'INTEGER'],
  // The zone the organizer chose, used to show the deadline.
  ['events', 'timezone', "TEXT NOT NULL DEFAULT 'UTC'"],
];

export const newToken = () => randomBytes(24).toString('base64url');

/** Open the database and return small query helpers. */
export function openDb(path) {
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(SCHEMA);
  for (const [table, column, type] of NEW_COLUMNS) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
  const cache = new Map();
  const prepare = (sql) => {
    if (!cache.has(sql)) cache.set(sql, db.prepare(sql));
    return cache.get(sql);
  };
  return {
    get: (sql, ...args) => prepare(sql).get(...args),
    all: (sql, ...args) => prepare(sql).all(...args),
    run: (sql, ...args) => prepare(sql).run(...args),
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close(),
  };
}
