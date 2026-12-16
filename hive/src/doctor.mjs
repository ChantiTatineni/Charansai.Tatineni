// hive doctor: checks every piece of the deployment and says how to fix what is missing.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { REPO_ROOT, HIVE_DIR, dbPath, loadConfig, loadEnvFile } from './config.mjs';
import { openDb } from './db.mjs';
import { nextRun } from './cron.mjs';
import { resumeSettings } from './resume/cli.mjs';
import { sofficeBin } from './resume/render.mjs';
import { latexEngine } from './resume/latex.mjs';

const OK = 'ok'; const WARN = 'warn'; const FAIL = 'fail';

function sh(cmd, args) {
  try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }).trim(); } catch { return null; }
}
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

export function doctor() {
  const envLoaded = loadEnvFile();
  const env = process.env;
  const checks = [];
  const add = (area, status, detail, fix) => checks.push({ area, status, detail, fix });

  const [maj, min] = process.versions.node.split('.').map(Number);
  add('Node', maj > 22 || (maj === 22 && min >= 5) ? OK : FAIL, process.versions.node, 'install Node 22.5 or newer');

  try {
    const db = openDb();
    const n = db.prepare('SELECT COUNT(*) n FROM memories').get().n;
    add('Memory database', OK, `${dbPath()} (${n} memories)`);
  } catch (err) { add('Memory database', FAIL, err.message, 'run hive/scripts/setup.sh'); }

  const claudeVersion = sh('claude', ['--version']);
  add('Claude Code CLI', claudeVersion ? OK : FAIL, claudeVersion || 'not on PATH', 'npm install -g @anthropic-ai/claude-code');

  const claudeJson = readJson(join(homedir(), '.claude.json'));
  const trusted = claudeJson?.projects?.[REPO_ROOT]?.hasTrustDialogAccepted === true;
  add('Workspace trusted', trusted ? OK : WARN, trusted ? REPO_ROOT : 'project settings, hooks and MCP servers are ignored by headless runs until trusted',
    'hive/scripts/setup.sh (trusts the folder) or start claude here once and accept');

  const creds = env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.CLAUDE_CODE_OAUTH_TOKEN
    || existsSync(join(homedir(), '.claude', '.credentials.json')) || existsSync(join(homedir(), '.config', 'anthropic'));
  add('Claude credentials', creds ? OK : WARN, creds ? 'found' : 'none found (macOS keychain logins are not visible here)', 'claude login, or set ANTHROPIC_API_KEY / CLAUDE_CODE_OAUTH_TOKEN in hive/.env');

  const mcp = readJson(join(REPO_ROOT, '.mcp.json'))?.mcpServers || {};
  add('MCP servers', mcp['hive-memory'] ? OK : FAIL, Object.keys(mcp).join(', ') || 'none', 'restore .mcp.json');
  add('GitHub MCP token', env.GITHUB_PERSONAL_ACCESS_TOKEN ? OK : WARN, env.GITHUB_PERSONAL_ACCESS_TOKEN ? 'set' : 'GITHUB_PERSONAL_ACCESS_TOKEN not set', 'add a fine-grained token to hive/.env');

  const settings = readJson(join(REPO_ROOT, '.claude', 'settings.json')) || {};
  add('Memory and trace hooks', settings.hooks?.SessionStart && settings.hooks?.PostToolUse ? OK : FAIL, 'SessionStart, PostToolUse, SubagentStop', 'restore .claude/settings.json');

  const agents = existsSync(join(REPO_ROOT, '.claude', 'agents')) ? readdirSync(join(REPO_ROOT, '.claude', 'agents')).filter((f) => f.endsWith('.md')) : [];
  add('Agents', agents.length >= 11 ? OK : WARN, `${agents.length} defined`);

  const cfCache = sh('bash', ['-c', 'ls ~/.npm/_npx/*/node_modules/claude-flow/package.json 2>/dev/null | head -1']);
  add('Claude Flow 3.85.6', cfCache ? OK : WARN, cfCache ? 'cached for npx' : 'not downloaded yet (first MCP start will fetch it)', 'hive/scripts/claude-flow.sh version');
  add('Claude Flow state', existsSync(join(REPO_ROOT, '.claude-flow', 'hive-mind')) ? OK : WARN, '.claude-flow/hive-mind', 'hive/scripts/claude-flow.sh init');

  // Ask Claude Code itself: the marketplace listing can be downloaded without the plugin being installed.
  let plugins = null;
  try { plugins = JSON.parse(sh('claude', ['plugin', 'list', '--json']) || 'null'); } catch { plugins = null; }
  const hm = Array.isArray(plugins) ? plugins.find((p) => /^hivemind@/.test(p.id)) : null;
  add('Hivemind plugin', hm?.enabled ? OK : WARN,
    hm ? `${hm.id} ${hm.version}${hm.enabled ? '' : ' (disabled)'}` : plugins ? 'not installed (only enabled in project settings)' : 'could not query claude plugin list',
    'claude plugin marketplace add activeloopai/hivemind && claude plugin install hivemind@hivemind, then /hivemind:login inside claude');

  add('Bridge dependencies', existsSync(join(HIVE_DIR, 'node_modules', '@anthropic-ai', 'claude-agent-sdk')) ? OK : FAIL, '@anthropic-ai/claude-agent-sdk', 'cd hive && npm install');
  const bridge = env.HIVE_BRIDGE;
  const tokenFor = { telegram: ['TELEGRAM_BOT_TOKEN'], slack: ['SLACK_BOT_TOKEN', 'SLACK_APP_TOKEN'], discord: ['DISCORD_BOT_TOKEN'] }[bridge] || [];
  const missing = tokenFor.filter((k) => !env[k]);
  if (!bridge) add('Chat bridge', WARN, 'HIVE_BRIDGE not set', 'set HIVE_BRIDGE in hive/.env');
  else add('Chat bridge', !missing.length && env.HIVE_ALLOWED_USERS ? OK : WARN,
    `${bridge}${missing.length ? '; missing ' + missing.join(', ') : ''}${env.HIVE_ALLOWED_USERS ? '' : '; HIVE_ALLOWED_USERS empty'}`, 'fill hive/.env');
  const notify = (env.TELEGRAM_BOT_TOKEN && env.HIVE_NOTIFY_TELEGRAM_CHAT) || env.SLACK_WEBHOOK_URL || env.DISCORD_WEBHOOK_URL;
  add('Report delivery', notify ? OK : WARN, notify ? 'configured' : 'reports only go to logs', 'set HIVE_NOTIFY_TELEGRAM_CHAT, SLACK_WEBHOOK_URL or DISCORD_WEBHOOK_URL');

  const jobs = loadConfig().schedule || [];
  add('Schedule', jobs.length ? OK : WARN, jobs.map((j) => `${j.name} next ${nextRun(j.cron)?.toISOString().slice(0, 16)}`).join('; '));
  add('hive/.env', envLoaded ? OK : WARN, envLoaded ? 'loaded' : 'missing', 'cp hive/.env.example hive/.env');

  const rs = resumeSettings();
  const prof = readJson(rs.profilePath);
  add('Resume profile', prof ? OK : WARN, prof ? `${rs.profilePath} (${prof.experience?.length || 0} roles, ${prof.facts?.length || 0} facts)` : 'not imported',
    'node --no-warnings hive/src/cli.mjs resume import <your-resume.txt>');
  if (rs.format === 'latex') {
    const eng = latexEngine();
    add('Resume PDF export', eng ? OK : WARN, eng ? `${eng} (LaTeX layout); output to ${rs.outputDir}` : 'no pdflatex: /tailor-resume writes .tex for Overleaf instead of a PDF',
      'install TeX Live (apt install texlive-latex-recommended texlive-latex-extra), MacTeX or MiKTeX');
  } else {
    add('Resume PDF export', sofficeBin() ? OK : WARN, sofficeBin() ? `LibreOffice; output to ${rs.outputDir}` : 'LibreOffice missing: /tailor-resume makes DOCX only',
      'install LibreOffice (apt install libreoffice-writer, brew install --cask libreoffice)');
  }
  return checks;
}

export function formatDoctor(checks) {
  const icon = { ok: '✓', warn: '!', fail: '✗' };
  const lines = checks.map((c) => `${icon[c.status]} ${c.area}: ${c.detail}${c.status !== OK && c.fix ? `\n    fix: ${c.fix}` : ''}`);
  const fails = checks.filter((c) => c.status === FAIL).length;
  const warns = checks.filter((c) => c.status === WARN).length;
  lines.push('', fails ? `${fails} problem(s) block the hive.` : warns ? `Core is healthy; ${warns} optional item(s) still to configure.` : 'Everything is configured.');
  return lines.join('\n');
}
