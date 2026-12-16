// `hive resume ...`: the toolchain behind /tailor-resume.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { loadConfig, repoPath } from '../config.mjs';
import { parseResumeText } from './parse.mjs';
import { keywords, score, scoreMarkdown, scoreText } from './match.mjs';
import { lint, formatLint } from './lint.mjs';
import { build } from './render.mjs';

export const RESUME_HELP = `Resume tailoring (ATS)
  hive resume import <resume.txt|-> [--force]  base resume text -> your private profile
  hive resume profile                          where the profile is and what it holds
  hive resume fact add <text...> [--role COMPANY]   record a fact you confirmed
  hive resume fact list
  hive resume confidential add <name> --alias "a trailer OEM client"
  hive resume new <company> [--role TITLE]     job folder with jd.txt and a resume.json draft
  hive resume keywords <jd.txt> [--json]       requirement lines and keyword tiers
  hive resume score <jd.txt> <resume.json> [--md|--json]
  hive resume lint <resume.json> [--json]      length, structure and honesty checks
  hive resume build <resume.json> [--out DIR] [--name BASE] [--format latex|docx] [--no-pdf]
  hive resume check <jd.txt> <resume.json> [--out DIR] [--name BASE] [--format latex|docx] [--no-pdf] [--json]
                                               lint + build + page count + score; exit 1 on errors`;

export function resumeSettings() {
  const cfg = loadConfig().resume || {};
  const expand = (p) => (p.startsWith('~') ? join(homedir(), p.slice(1)) : p);
  return {
    profilePath: process.env.HIVE_RESUME_PROFILE || repoPath(cfg.profilePath || 'hive/private/profile.json'),
    outputDir: resolve(expand(process.env.HIVE_RESUME_OUT || cfg.outputDir || '~/Downloads/NEW jobs')),
    maxPages: cfg.maxPages ?? 1,
    rules: cfg.rules || {},
    style: cfg.style || {},
    format: process.env.HIVE_RESUME_FORMAT || cfg.format || 'docx',
  };
}

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const readText = (f) => (f === '-' ? readFileSync(0, 'utf8') : readFileSync(f, 'utf8'));
const slug = (s) => String(s).replace(/[^\w&.-]+/g, '_').replace(/^_+|_+$/g, '');

function loadProfile(S, required = true) {
  if (existsSync(S.profilePath)) return readJson(S.profilePath);
  if (required) throw new Error(`no profile at ${S.profilePath}: run "hive resume import <your-resume.txt>" first`);
  return null;
}
const saveProfile = (S, p) => { mkdirSync(dirname(S.profilePath), { recursive: true }); writeFileSync(S.profilePath, JSON.stringify(p, null, 2) + '\n', { mode: 0o600 }); };

function baseName(resume, flags, file) {
  if (flags.name && flags.name !== true) return String(flags.name);
  const meta = resume.target || {};
  const who = slug(resume.name || 'Resume');
  return meta.company ? `${who}_Resume_${slug(meta.company)}${meta.role ? `_${slug(meta.role)}` : ''}` : `${who}_Resume_${slug(dirname(resolve(file)).split(/[/\\]/).pop())}`;
}

export async function resumeCommand(pos, flags, out) {
  const [sub, ...args] = pos;
  const S = resumeSettings();
  const json = flags.json === true;
  switch (sub) {
    case 'import': {
      if (!args[0]) throw new Error('usage: hive resume import <resume.txt|->');
      if (existsSync(S.profilePath) && !flags.force) throw new Error(`${S.profilePath} exists; pass --force to replace it (facts and confidential names are kept)`);
      const old = loadProfile(S, false) || {};
      const p = parseResumeText(readText(args[0]));
      p.facts = old.facts || []; p.confidential = old.confidential || [];
      saveProfile(S, p);
      return out(`Profile saved to ${S.profilePath}: ${p.experience.length} roles, ${p.education.length} schools, ${p.skills.length} skill rows. Check it: the importer guesses at layout.`);
    }
    case 'profile': {
      const p = loadProfile(S);
      return out(json ? p : [
        `Profile: ${S.profilePath}`, `Output:  ${S.outputDir}`,
        ...p.experience.map((r) => `  ${r.title}, ${r.company} (${r.dates}): ${r.bullets.length} bullets`),
        `Facts: ${(p.facts || []).length}   Confidential names: ${(p.confidential || []).length}`,
      ].join('\n'));
    }
    case 'fact': {
      const p = loadProfile(S);
      p.facts ||= [];
      if (args[0] === 'add') {
        const text = args.slice(1).join(' ').trim();
        if (!text) throw new Error('usage: hive resume fact add <text...> [--role COMPANY]');
        p.facts.push(flags.role && flags.role !== true ? { text, role: String(flags.role), added: new Date().toISOString().slice(0, 10) } : { text, added: new Date().toISOString().slice(0, 10) });
        saveProfile(S, p);
        return out(`Fact ${p.facts.length} recorded.`);
      }
      return out(json ? p.facts : p.facts.map((f, i) => `${i + 1}. ${typeof f === 'string' ? f : `${f.text}${f.role ? `  [${f.role}]` : ''}`}`).join('\n') || 'No facts yet.');
    }
    case 'confidential': {
      const p = loadProfile(S);
      if (args[0] !== 'add' || !args[1]) throw new Error('usage: hive resume confidential add <name> --alias "a trailer OEM client"');
      (p.confidential ||= []).push({ name: args.slice(1).join(' '), alias: flags.alias && flags.alias !== true ? String(flags.alias) : '' });
      saveProfile(S, p);
      return out('Recorded. Lint now fails any resume that names it.');
    }
    case 'new': {
      if (!args[0]) throw new Error('usage: hive resume new <company> [--role TITLE]');
      const p = loadProfile(S);
      const company = args.join(' ');
      const role = flags.role && flags.role !== true ? String(flags.role) : '';
      const dir = join(S.outputDir, slug(role ? `${company} ${role}` : company));
      mkdirSync(dir, { recursive: true });
      const draft = join(dir, 'resume.json');
      if (!existsSync(draft)) {
        const { facts, confidential, ...base } = p;
        base.experience = base.experience.map(({ facts: _f, altTitles: _a, ...r }) => r);
        writeFileSync(draft, JSON.stringify({ target: { company, role }, ...base }, null, 2) + '\n');
      }
      if (!existsSync(join(dir, 'jd.txt'))) writeFileSync(join(dir, 'jd.txt'), '');
      return out(json ? { dir, resume: draft, jd: join(dir, 'jd.txt') } : `Job folder: ${dir}\n  jd.txt       paste the job description here\n  resume.json  draft copied from your profile`);
    }
    case 'keywords': {
      if (!args[0]) throw new Error('usage: hive resume keywords <jd.txt>');
      const jd = readText(args[0]);
      const k = keywords(jd);
      if (json) return out(k);
      return out([1, 2, 3].map((t) => `Tier ${t}: ${k[t].join(', ') || '-'}`).join('\n'));
    }
    case 'score': {
      if (args.length < 2) throw new Error('usage: hive resume score <jd.txt> <resume.json|resume.txt>');
      const res = score(readText(args[0]), args[1].endsWith('.json') ? readJson(args[1]) : readText(args[1]));
      return out(json ? res : flags.md ? scoreMarkdown(res) : scoreText(res));
    }
    case 'lint': {
      if (!args[0]) throw new Error('usage: hive resume lint <resume.json>');
      const res = lint(readJson(args[0]), { profile: loadProfile(S, false), rules: S.rules });
      out(json ? res : formatLint(res));
      if (res.errors.length) process.exitCode = 1;
      return;
    }
    case 'build':
    case 'check': {
      const [jdFile, file] = sub === 'check' ? args : [null, args[0]];
      if (!file) throw new Error(`usage: hive resume ${sub === 'check' ? 'check <jd.txt> <resume.json>' : 'build <resume.json>'}`);
      const resume = readJson(file);
      const outDir = flags.out && flags.out !== true ? resolve(String(flags.out)) : dirname(resolve(file));
      const report = {};
      if (sub === 'check') report.lint = lint(resume, { profile: loadProfile(S, false), rules: S.rules });
      report.files = await build(resume, { outDir, base: baseName(resume, flags, file), pdf: !flags['no-pdf'], style: S.style, format: flags.format && flags.format !== true ? String(flags.format) : S.format });
      if (report.files.pages > S.maxPages) (report.lint ||= { errors: [], warnings: [] }).errors.push({ where: 'layout', msg: `${report.files.pages} pages (limit ${S.maxPages})` });
      if (jdFile) report.score = score(readText(jdFile), resume);
      const errors = report.lint?.errors.length || 0;
      if (json) out(report);
      else {
        const f = report.files;
        const lines = [`DOCX ${f.docx}`, `TXT  ${f.txt}`, ...(f.tex ? [`TEX  ${f.tex}`] : []), f.pdf ? `PDF  ${f.pdf} (${f.pages} page${f.pages === 1 ? '' : 's'})` : `PDF  not built: ${f.reason || 'skipped'}`];
        if (report.lint) lines.push('', formatLint(report.lint));
        if (report.score) lines.push('', scoreText(report.score));
        out(lines.join('\n'));
      }
      if (errors) process.exitCode = 1;
      return;
    }
    default:
      return out(RESUME_HELP);
  }
}

