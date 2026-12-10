import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCron, matches, nextRun } from '../src/cron.mjs';

test('parses fields, ranges, lists and steps', () => {
  const c = parseCron('*/15 9-17 * * 1-5');
  assert.deepEqual([...c.minute], [0, 15, 30, 45]);
  assert.deepEqual([...c.hour], [9, 10, 11, 12, 13, 14, 15, 16, 17]);
  assert.deepEqual([...parseCron('0 0 1,15 * *').dom], [1, 15]);
  assert.ok(parseCron('0 0 * * 7').dow.has(0));
  assert.throws(() => parseCron('61 * * * *'));
  assert.throws(() => parseCron('* * * *'));
});

test('matches weekday morning standup', () => {
  assert.equal(matches('41 8 * * 1-5', new Date(2026, 11, 10, 8, 41)), true); // Thursday
  assert.equal(matches('41 8 * * 1-5', new Date(2026, 11, 12, 8, 41)), false); // Saturday
  assert.equal(matches('41 8 * * 1-5', new Date(2026, 11, 10, 8, 42)), false);
});

test('day-of-month and day-of-week are OR-ed when both are restricted', () => {
  assert.equal(matches('0 0 1 * 1', new Date(2026, 11, 7, 0, 0)), true); // a Monday, not the 1st
  assert.equal(matches('0 0 1 * 1', new Date(2026, 11, 1, 0, 0)), true); // the 1st, a Tuesday
});

test('nextRun finds the next nightly slot', () => {
  const n = nextRun('17 2 * * *', new Date(2026, 11, 10, 14, 0));
  assert.equal(n.getDate(), 11);
  assert.equal(n.getHours(), 2);
  assert.equal(n.getMinutes(), 17);
});
