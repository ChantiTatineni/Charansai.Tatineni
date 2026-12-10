#!/usr/bin/env -S node --no-warnings
// Sends stdin (or the arguments) to whichever chat is configured. Used by cron jobs.
//   HIVE_NOTIFY_TELEGRAM_CHAT + TELEGRAM_BOT_TOKEN, SLACK_WEBHOOK_URL, or DISCORD_WEBHOOK_URL
import { readFileSync } from 'node:fs';
import { redact } from './redact.mjs';
import { chunk } from './bridge/router.mjs';
import { loadEnvFile } from './config.mjs';

loadEnvFile();

const text = redact(process.argv.slice(2).join(' ') || readFileSync(0, 'utf8')).trim();
if (!text) process.exit(0);

const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  .then((r) => { if (!r.ok) throw new Error(`${url.split('/')[2]} answered ${r.status}`); });

const sent = [];
const { TELEGRAM_BOT_TOKEN, HIVE_NOTIFY_TELEGRAM_CHAT, SLACK_WEBHOOK_URL, DISCORD_WEBHOOK_URL } = process.env;
try {
  if (TELEGRAM_BOT_TOKEN && HIVE_NOTIFY_TELEGRAM_CHAT) {
    for (const part of chunk(text, 3500)) await post(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, { chat_id: HIVE_NOTIFY_TELEGRAM_CHAT, text: part });
    sent.push('telegram');
  }
  if (SLACK_WEBHOOK_URL) { for (const part of chunk(text, 3500)) await post(SLACK_WEBHOOK_URL, { text: part }); sent.push('slack'); }
  if (DISCORD_WEBHOOK_URL) { for (const part of chunk(text, 1900)) await post(DISCORD_WEBHOOK_URL, { content: part }); sent.push('discord'); }
} catch (err) {
  console.error(`notify: ${err.message}`);
  process.exitCode = 1;
}
if (!sent.length) console.log(text);
