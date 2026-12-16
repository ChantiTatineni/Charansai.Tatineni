// Rules every tailored resume must pass before it is delivered. Errors block
// delivery; warnings go into the gap report. The honesty checks compare the
// tailored resume with the base profile and the user-confirmed facts ledger.
import { LEXICON, words, sentenceCount, containsPhrase, metrics, stripMarkup, tokens, stem } from './text.mjs';

export const DEFAULT_RULES = { maxBulletWords: 32, minBullets: 4, maxBullets: 5, maxProjectBullets: 3, internMinBullets: 2 };
const INTERN = /\b(intern|internship|co-?op)\b/i;
const WEAK = /^(responsible for|duties included|worked on|helped|assisted with|tasked with|in charge of)\b/i;

const norm = (s) => stripMarkup(s).toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
const factText = (f) => (typeof f === 'string' ? f : f?.text || '');

// Everything the user has stated about one role, plus global facts.
function roleCorpus(profile, role) {
  const p = (profile.experience || []).find((x) => sameRole(x, role));
  const facts = (profile.facts || []).filter((f) => typeof f === 'string' || !f.role || norm(f.role) === norm(role.company));
  return [...(p?.bullets || []), ...(p?.facts || []).map(factText), ...facts.map(factText)].join('\n');
}

function profileCorpus(profile) {
  const parts = [profile.summary || ''];
  for (const r of profile.experience || []) parts.push(r.title, r.company, ...(r.bullets || []), ...(r.facts || []).map(factText));
  for (const p of profile.projects || []) parts.push(p.name, p.tools || '', ...(p.bullets || []));
  for (const [k, v] of profile.skills || []) parts.push(k, v);
  parts.push(...(profile.certifications || []), ...(profile.facts || []).map(factText));
  return parts.join('\n');
}

export function sameRole(a, b) {
  return norm(a.company) === norm(b.company) && norm(a.dates) === norm(b.dates);
}

export function lint(resume, { profile = null, rules = {} } = {}) {
  const R = { ...DEFAULT_RULES, ...rules };
  const errors = []; const warnings = [];
  const err = (where, msg) => errors.push({ where, msg });
  const warn = (where, msg) => warnings.push({ where, msg });

  if (!resume?.name) err('header', 'name is missing');
  if (!resume?.experience?.length) err('experience', 'no roles');

  const checkBullet = (where, b) => {
    const n = words(b).length;
    if (n > R.maxBulletWords) err(where, `${n} words (limit ${R.maxBulletWords})`);
    if (sentenceCount(b) > 1) err(where, 'more than one sentence');
    if (WEAK.test(stripMarkup(b))) warn(where, 'starts with a weak opener; lead with an action verb');
    if (!/[.]$/.test(stripMarkup(b).trim())) warn(where, 'does not end with a period');
  };

  (resume.experience || []).forEach((role, i) => {
    const id = `E${i + 1}`;
    const bl = role.bullets || [];
    const min = INTERN.test(role.title || '') ? R.internMinBullets : R.minBullets;
    if (bl.length < min || bl.length > R.maxBullets) err(id, `${bl.length} bullets (want ${min}-${R.maxBullets})`);
    const verbs = new Map();
    bl.forEach((b, j) => {
      checkBullet(`${id}B${j + 1}`, b);
      const v = stripMarkup(b).split(/\s+/)[0]?.toLowerCase();
      if (v) verbs.set(v, [...(verbs.get(v) || []), j + 1]);
    });
    for (const [v, at] of verbs) if (at.length > 1) warn(id, `"${v}" opens bullets ${at.join(', ')}; vary the verbs`);
  });
  (resume.projects || []).forEach((p, i) => {
    if ((p.bullets || []).length > R.maxProjectBullets) err(`P${i + 1}`, `${p.bullets.length} bullets (limit ${R.maxProjectBullets})`);
    (p.bullets || []).forEach((b, j) => checkBullet(`P${i + 1}B${j + 1}`, b));
  });

  if (!profile) { warn('profile', 'no base profile given: honesty checks skipped'); return { errors, warnings }; }

  // Names under NDA must never appear.
  const { facts: _f, confidential: _c, ...printed } = resume;
  const all = JSON.stringify(printed).toLowerCase();
  for (const c of profile.confidential || []) {
    const name = typeof c === 'string' ? c : c.name;
    if (name && all.includes(name.toLowerCase())) err('confidential', `"${name}" must not appear${c.alias ? `; write "${c.alias}"` : ''}`);
  }

  // Employers, titles and dates are facts, not tailoring material.
  (resume.experience || []).forEach((role, i) => {
    const base = (profile.experience || []).find((p) => sameRole(p, role));
    if (!base) { err(`E${i + 1}`, `"${role.company}, ${role.dates}" is not a role in your profile`); return; }
    const titles = [base.title, ...(base.altTitles || [])].map(norm);
    if (!titles.includes(norm(role.title))) err(`E${i + 1}`, `title "${role.title}" differs from your profile ("${base.title}")`);
  });
  const missing = (profile.experience || []).filter((p) => !(resume.experience || []).some((r) => sameRole(r, p)));
  for (const m of missing) warn('experience', `role left out: ${m.title}, ${m.company} (${m.dates})`);
  (resume.education || []).forEach((e, i) => {
    const base = (profile.education || []).find((p) => norm(p.school) === norm(e.school));
    if (!base) err(`ED${i + 1}`, `"${e.school}" is not in your profile`);
    else if (norm(base.degree) !== norm(e.degree) || norm(base.dates) !== norm(e.dates)) err(`ED${i + 1}`, 'degree or dates differ from your profile');
  });

  // Every number must come from the same role's record or a confirmed fact.
  (resume.experience || []).forEach((role, i) => {
    const known = new Set(metrics(roleCorpus(profile, role)));
    (role.bullets || []).forEach((b, j) => {
      for (const m of metrics(b)) if (!known.has(m)) err(`E${i + 1}B${j + 1}`, `number ${m} is not in this role's record or confirmed facts`);
    });
  });

  // Tools and methods must be ones you have stated.
  const corpus = profileCorpus(profile);
  const seen = new Set();
  const lexHits = (text) => {
    const hits = Object.entries(LEXICON).filter(([k]) => containsPhrase(text, k)).map(([, v]) => v);
    return hits.filter((h) => !hits.some((o) => o !== h && o.length > h.length && containsPhrase(o, h)));
  };
  const checkTerms = (where, text) => {
    for (const term of lexHits(text)) {
      const key = `${where}:${term}`;
      if (seen.has(key) || containsPhrase(corpus, term)) continue;
      seen.add(key);
      err(where, `"${term}" is not in your profile or confirmed facts`);
    }
  };
  (resume.experience || []).forEach((r, i) => (r.bullets || []).forEach((b, j) => checkTerms(`E${i + 1}B${j + 1}`, b)));
  (resume.skills || []).forEach(([k, v], i) => {
    checkTerms(`SK${i + 1}`, v);
    for (const item of String(v).split(/,|;/).map((s) => s.trim()).filter(Boolean)) {
      const sig = tokens(item).filter((t) => t.length > 2);
      if (sig.length && !sig.some((t) => tokens(corpus).map(stem).includes(stem(t)))) warn(`SK${i + 1}`, `"${item}" does not appear anywhere in your profile`);
    }
  });
  if (resume.summary) checkTerms('SUM', resume.summary);
  return { errors, warnings };
}

export function formatLint({ errors, warnings }) {
  const out = [];
  for (const e of errors) out.push(`ERROR ${e.where}: ${e.msg}`);
  for (const w of warnings) out.push(`warn  ${w.where}: ${w.msg}`);
  out.push(errors.length ? `${errors.length} error(s): fix before delivering.` : `No errors${warnings.length ? `; ${warnings.length} warning(s)` : ''}.`);
  return out.join('\n');
}
