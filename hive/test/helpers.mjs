import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.mjs';

export function tempDbPath() {
  return join(mkdtempSync(join(tmpdir(), 'hive-test-')), 'hive.db');
}
export function tempDb() {
  return openDb(tempDbPath());
}
