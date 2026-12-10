// Loads hive.config.json and resolves paths against the repository root.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const HIVE_DIR = resolve(here, '..');
export const REPO_ROOT = process.env.CLAUDE_PROJECT_DIR || resolve(HIVE_DIR, '..');

let cached;
export function loadConfig() {
  if (cached) return cached;
  const file = resolve(HIVE_DIR, 'config', 'hive.config.json');
  const cfg = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  cached = cfg;
  return cfg;
}

export function repoPath(p) {
  return isAbsolute(p) ? p : resolve(REPO_ROOT, p);
}

export function dbPath() {
  return process.env.HIVE_DB || repoPath(loadConfig().databasePath || 'hive/.memory/hive.db');
}

// Loads hive/.env into process.env without overriding variables already set.
export function loadEnvFile(file = resolve(HIVE_DIR, '.env')) {
  if (!existsSync(file)) return false;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    if (process.env[m[1]] === undefined && v !== '') process.env[m[1]] = v;
  }
  return true;
}
