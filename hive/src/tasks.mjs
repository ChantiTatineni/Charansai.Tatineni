// Objectives and the task board the Queen uses to assign and track work.
import { now, newId } from './db.mjs';

export const TASK_STATUSES = ['pending', 'in_progress', 'blocked', 'review', 'done', 'failed'];

export function createObjective(db, { title, description = '' }) {
  const id = newId('obj');
  const t = now();
  db.prepare('INSERT INTO objectives (id, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, title, description, t, t);
  return db.prepare('SELECT * FROM objectives WHERE id = ?').get(id);
}

export function setObjectiveStatus(db, id, status) {
  return db.prepare('UPDATE objectives SET status = ?, updated_at = ? WHERE id = ?').run(status, now(), id).changes > 0;
}

export function addTask(db, { title, description = '', agent = null, objectiveId = null, dependsOn = [] }) {
  if (!title) throw new Error('a task needs a title');
  const id = newId('task');
  const t = now();
  db.prepare(`INSERT INTO tasks (id, objective_id, title, description, agent, depends_on, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, objectiveId, title, description, agent, JSON.stringify(dependsOn), t, t);
  return getTask(db, id);
}

export function getTask(db, id) {
  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  return row ? { ...row, depends_on: JSON.parse(row.depends_on) } : null;
}

export function updateTask(db, id, { status, result, agent }) {
  if (status && !TASK_STATUSES.includes(status)) throw new Error(`unknown status ${status}; use one of ${TASK_STATUSES.join(', ')}`);
  const cur = getTask(db, id);
  if (!cur) throw new Error(`no task ${id}`);
  db.prepare('UPDATE tasks SET status = ?, result = ?, agent = ?, updated_at = ? WHERE id = ?')
    .run(status ?? cur.status, result ?? cur.result, agent ?? cur.agent, now(), id);
  return getTask(db, id);
}

export function listTasks(db, { status, objectiveId, agent } = {}) {
  const where = [];
  const args = [];
  if (status) { where.push('status = ?'); args.push(status); }
  if (objectiveId) { where.push('objective_id = ?'); args.push(objectiveId); }
  if (agent) { where.push('agent = ?'); args.push(agent); }
  return db.prepare(`SELECT * FROM tasks ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at`)
    .all(...args).map((r) => ({ ...r, depends_on: JSON.parse(r.depends_on) }));
}

// Tasks whose dependencies are all done: what the Queen can dispatch in parallel next.
export function readyTasks(db, objectiveId) {
  const all = listTasks(db, objectiveId ? { objectiveId } : {});
  const done = new Set(all.filter((t) => t.status === 'done').map((t) => t.id));
  return all.filter((t) => t.status === 'pending' && t.depends_on.every((d) => done.has(d)));
}

export function listObjectives(db, { status } = {}) {
  return status
    ? db.prepare('SELECT * FROM objectives WHERE status = ? ORDER BY created_at').all(status)
    : db.prepare('SELECT * FROM objectives ORDER BY created_at').all();
}
