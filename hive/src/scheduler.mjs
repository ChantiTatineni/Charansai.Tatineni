#!/usr/bin/env -S node --no-warnings
// Always-on scheduler: runs the jobs in hive.config.json "schedule" at their cron
// times (in the TZ environment variable's time zone). Use it instead of crontab in
// Docker or under systemd. One run of a job at a time; output goes to hive/.memory/logs.
import { spawn } from 'node:child_process';
import { mkdirSync, createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, loadEnvFile, repoPath, REPO_ROOT } from './config.mjs';

loadEnvFile();
import { parseCron, matches, nextRun } from './cron.mjs';

const logDir = repoPath('hive/.memory/logs');
mkdirSync(logDir, { recursive: true });

const jobs = (loadConfig().schedule || []).map((j) => ({ ...j, cronParsed: parseCron(j.cron) }));
const running = new Set();
const log = (msg) => console.log(`${new Date().toISOString()} ${msg}`);

function runJob(job) {
  if (running.has(job.name)) { log(`${job.name}: still running, skipped`); return; }
  running.add(job.name);
  const stamp = new Date().toISOString().slice(0, 10);
  const out = createWriteStream(join(logDir, `scheduler-${job.name}-${stamp}.log`), { flags: 'a' });
  log(`${job.name}: start`);
  const child = spawn('bash', [repoPath(job.run)], { cwd: REPO_ROOT, env: process.env });
  child.stdout.pipe(out, { end: false });
  child.stderr.pipe(out, { end: false });
  child.on('close', (code) => {
    running.delete(job.name);
    out.end();
    log(`${job.name}: exit ${code}`);
  });
}

const once = process.argv.indexOf('--run');
if (once > -1) {
  const job = jobs.find((j) => j.name === process.argv[once + 1]);
  if (!job) { console.error(`no job ${process.argv[once + 1]}; jobs: ${jobs.map((j) => j.name).join(', ')}`); process.exit(1); }
  runJob(job);
} else {
  if (!jobs.length) { console.error('no jobs in hive.config.json "schedule"'); process.exit(1); }
  log(`scheduler up (TZ=${process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone})`);
  for (const j of jobs) log(`  ${j.name} "${j.cron}" next ${nextRun(j.cron)?.toString()}`);
  let last = -1;
  const tick = () => {
    const now = new Date();
    const minute = Math.floor(now.getTime() / 60_000);
    if (minute !== last) {
      last = minute;
      for (const j of jobs) if (matches(j.cronParsed, now)) runJob(j);
    }
  };
  setInterval(tick, 10_000);
  tick();
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { log('scheduler stopping'); process.exit(0); });
}
