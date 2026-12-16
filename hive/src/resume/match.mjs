// Job description analysis: requirement lines, keyword tiers, and how closely a
// resume mirrors them. The numbers are a heuristic for ATS keyword matching, not
// a promise about any particular ATS.
import { LEXICON, STOP, tokens, stem, content, containsPhrase, stripMarkup } from './text.mjs';

const BULLET = /^\s*(?:[•●▪◦*·‣-]|\d+[.)])\s+/;
const BOILERPLATE = /\b(401\s*\(?k\)?|equal opportunity|eoe|benefits?|pension|paid time off|pto|holidays?|vacation|insurance|dental|vision|medical|disability|salary|compensation|per year|per hour|tuition|wellness|veteran|diversity|inclusion|accommodation|background check|drug test|affinity|founded|fortune 500|established in|#li-|job segment|apply now|e-verify|sponsorship|flexible spending|hsa|fsa|eap|life insurance)\b/i;
const HEADER = /^[A-Z][A-Za-z /&'()-]{2,60}:?$/;
const SKIP_SECTION = /\b(company|about|who we are|benefits?|perks|additional|equal|why (join|work)|our (mission|values|culture|story)|compensation|salary|eeo|disclaimer|job board|location|physical requirements|work environment)\b/i;
const META = /^(date|location|company|job id|req(uisition)?( id| number)?|posted|closes|salary|pay|type|schedule|shift|department|reports to)\s*:/i;
const NOT_A_SKILL = /\b(travel|hiring level|lift \d+|pounds|relocation|visa|authorized to work|years? of age)\b/i;
const GENERIC = new Set(['apply', 'knowledge', 'skill', 'skills', 'ability', 'demonstrate', 'experience', 'perform', 'provide', 'support', 'ensure']);
const QUAL_SECTION = /(qualifications?|requirements?|required|must have|skills|education|experience)\s*:?\s*$/i;

// The lines of a JD a resume should answer: bullets, plus sentences from the
// summary paragraphs. Benefits, EEO and company boilerplate are dropped.
export function requirementLines(jd) {
  const lines = String(jd).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = [];
  let section = '';
  for (const line of lines) {
    if (!BULLET.test(line) && HEADER.test(line) && line.split(/\s+/).length <= 6) { section = line; continue; }
    if (SKIP_SECTION.test(section) || META.test(line) || BOILERPLATE.test(line) || NOT_A_SKILL.test(line)) continue;
    const qualified = QUAL_SECTION.test(section);
    if (BULLET.test(line)) {
      out.push({ text: line.replace(BULLET, '').trim(), section, qualified, bullet: true });
      continue;
    }
    for (const sentence of line.split(/(?<=[.!?])\s+(?=[A-Z])/)) {
      if (content(sentence).length >= 5 && !BOILERPLATE.test(sentence)) out.push({ text: sentence.trim(), section, qualified });
    }
  }
  const seen = new Set();
  return out.filter((r) => content(r.text).length >= 3 && !seen.has(r.text.toLowerCase()) && seen.add(r.text.toLowerCase()));
}

// Keyword tiers.
//   Tier 1: known engineering terms in the JD's bullet lists or qualification
//           sections, or repeated.
//   Tier 2: other known terms, and tool-like names (DraftSight, ERP).
//   Tier 3: repeated two-word phrases.
export function keywords(jd) {
  const reqs = requirementLines(jd);
  const all = reqs.map((r) => r.text).join('\n');
  const qual = reqs.filter((r) => r.qualified || r.bullet).map((r) => r.text).join('\n');
  const tiers = { 1: [], 2: [], 3: [] };
  const taken = new Set();
  const take = (tier, term) => {
    const key = tokens(term).map(stem).join(' ');
    if (!key || taken.has(key)) return;
    // A shorter term already covered by a longer one adds nothing.
    for (const t of taken) if (` ${t} `.includes(` ${key} `)) return;
    taken.add(key);
    tiers[tier].push(term);
  };
  const lex = Object.entries(LEXICON).sort((a, b) => b[0].length - a[0].length);
  const counts = (text, term) => {
    const hay = tokens(text).map(stem); const needle = tokens(term).map(stem); let n = 0;
    for (let i = 0; i + needle.length <= hay.length; i++) if (needle.every((w, j) => hay[i + j] === w)) n++;
    return n;
  };
  const found = lex.map(([k, v]) => ({ term: v, n: counts(all, k), q: counts(qual, k) })).filter((x) => x.n > 0);
  for (const f of found) if (f.q > 0 || f.n >= 2) take(1, f.term);
  for (const f of found) take(2, f.term);
  // Tool-like names the lexicon does not know: CamelCase or ALLCAPS words.
  for (const m of stripMarkup(all).matchAll(/\b(?:[A-Z][a-z]+[A-Z]\w*|[A-Z]{2,}[a-z]?s?)\b/g)) {
    if (!STOP.has(m[0].toLowerCase()) && !/^(II|III|IV|US|USA|TX|CA|IL|MO|OH|MI|MA|AND|OR|THE)$/.test(m[0])) take(2, m[0]);
  }
  const bigrams = new Map();
  for (const r of reqs) {
    const w = tokens(r.text);
    for (let i = 0; i + 1 < w.length; i++) {
      if (STOP.has(w[i]) || STOP.has(w[i + 1]) || GENERIC.has(w[i]) || GENERIC.has(w[i + 1]) || /^\d/.test(w[i])) continue;
      const k = `${stem(w[i])} ${stem(w[i + 1])}`;
      const e = bigrams.get(k) || { term: `${w[i]} ${w[i + 1]}`, n: 0 };
      e.n++; bigrams.set(k, e);
    }
  }
  [...bigrams.values()].filter((b) => b.n >= 2).sort((a, b) => b.n - a.n).slice(0, 15).forEach((b) => take(3, b.term));
  return tiers;
}

// Resume JSON to labelled lines: E1B2 = role 1 bullet 2, P1B1, SK1, ED1, SUM.
export function resumeLines(resume) {
  if (typeof resume === 'string') return resume.split(/\r?\n/).map((t, i) => ({ id: `L${i + 1}`, text: t })).filter((l) => l.text.trim());
  const lines = [];
  if (resume.summary) lines.push({ id: 'SUM', text: resume.summary });
  (resume.experience || []).forEach((r, i) => {
    lines.push({ id: `E${i + 1}`, text: `${r.title} ${r.company}` });
    (r.bullets || []).forEach((b, j) => lines.push({ id: `E${i + 1}B${j + 1}`, text: b }));
  });
  (resume.projects || []).forEach((p, i) => {
    lines.push({ id: `P${i + 1}`, text: `${p.name} ${p.tools || ''}` });
    (p.bullets || []).forEach((b, j) => lines.push({ id: `P${i + 1}B${j + 1}`, text: b }));
  });
  (resume.skills || []).forEach(([k, v], i) => lines.push({ id: `SK${i + 1}`, text: `${k}: ${v}` }));
  (resume.education || []).forEach((e, i) => {
    lines.push({ id: `ED${i + 1}`, text: `${e.degree} ${e.school}` });
    (e.notes || []).forEach((n, j) => lines.push({ id: `ED${i + 1}N${j + 1}`, text: n }));
  });
  (resume.certifications || []).forEach((c, i) => lines.push({ id: `CE${i + 1}`, text: c }));
  return lines;
}

function longestPhrase(a, b) {
  const sa = a.map(stem); const sb = b.map(stem);
  let best = [0, 0];
  for (let i = 0; i < sa.length; i++) for (let j = 0; j < sb.length; j++) {
    let k = 0; while (i + k < sa.length && j + k < sb.length && sa[i + k] === sb[j + k]) k++;
    const sig = a.slice(i, i + k).filter((w) => !STOP.has(w)).length;
    if (sig > 0 && k > best[1]) best = [i, k];
  }
  return a.slice(best[0], best[0] + best[1]).join(' ');
}

// For each requirement, the resume line that answers it best, with exact and
// stemmed coverage of the requirement's content words.
export function score(jd, resume) {
  const reqs = requirementLines(jd);
  const lines = resumeLines(resume);
  const text = lines.map((l) => l.text).join('\n');
  const rows = reqs.map((r, i) => {
    const want = [...new Set(content(r.text))];
    let best = { line: null, exact: 0, stemmed: 0 };
    for (const l of lines) {
      const have = new Set(content(l.text)); const haveStem = new Set([...have].map(stem));
      const exact = want.filter((w) => have.has(w)).length / (want.length || 1);
      const stemmed = want.filter((w) => haveStem.has(stem(w))).length / (want.length || 1);
      if (stemmed > best.stemmed || (stemmed === best.stemmed && exact > best.exact)) best = { line: l, exact, stemmed };
    }
    return {
      n: i + 1, requirement: r.text, qualified: r.qualified, match: best.line?.id || '-',
      exact: Math.round(best.exact * 100), stemmed: Math.round(best.stemmed * 100),
      phrase: best.line ? longestPhrase(tokens(r.text), tokens(best.line.text)) : '',
      missing: want.filter((w) => !content(best.line?.text || '').map(stem).includes(stem(w))),
    };
  });
  const tiers = keywords(jd);
  const coverage = {};
  for (const t of [1, 2, 3]) {
    const hit = tiers[t].filter((k) => containsPhrase(text, k));
    coverage[t] = { total: tiers[t].length, hit, miss: tiers[t].filter((k) => !hit.includes(k)) };
  }
  const avg = (k) => (rows.length ? Math.round(rows.reduce((s, r) => s + r[k], 0) / rows.length) : 0);
  const pct = (t) => coverage[t].hit.length / coverage[t].total;
  const stemAvg = avg('stemmed');
  // 60% stemmed mirroring per requirement is already very close JD language.
  // Tiers the JD does not use hand their weight to the ones it does.
  const parts = [[0.45, 1], [0.2, 2]].filter(([, t]) => coverage[t].total).map(([w, t]) => [w, pct(t)]);
  parts.push([0.35, Math.min(1, stemAvg / 60)]);
  const wsum = parts.reduce((a, [w]) => a + w, 0);
  const atsScore = Math.round((10 * parts.reduce((a, [w, v]) => a + w * v, 0)) / wsum * 10) / 10;
  return { rows, coverage, exact: avg('exact'), stemmed: stemAvg, atsScore };
}

const cell = (s) => String(s).replace(/\|/g, '/').replace(/\s+/g, ' ');

export function scoreMarkdown(res) {
  const out = ['| # | JD requirement | Resume line | Exact | Stemmed | Shared phrase |', '|---|---|---|---|---|---|'];
  for (const r of res.rows) out.push(`| ${r.n} | ${cell(r.requirement)} | ${r.match} | ${r.exact}% | ${r.stemmed}% | ${cell(r.phrase)} |`);
  out.push('', `Average: exact ${res.exact}%, stemmed ${res.stemmed}%. Keyword score ${res.atsScore}/10.`, '');
  for (const t of [1, 2, 3]) {
    const c = res.coverage[t];
    out.push(`- Tier ${t}: ${c.hit.length}/${c.total} covered${c.miss.length ? `; missing: ${c.miss.join(', ')}` : ''}`);
  }
  return out.join('\n');
}

export function scoreText(res) {
  const out = res.rows.map((r) => `${String(r.n).padStart(2)} ${r.match.padEnd(6)} ${String(r.exact).padStart(3)}% ${String(r.stemmed).padStart(3)}%  ${r.requirement.slice(0, 70)}${r.missing.length ? `\n              missing: ${r.missing.join(', ')}` : ''}`);
  out.push('', `exact ${res.exact}%  stemmed ${res.stemmed}%  keyword score ${res.atsScore}/10`);
  for (const t of [1, 2, 3]) {
    const c = res.coverage[t];
    out.push(`tier ${t}: ${c.hit.length}/${c.total}${c.miss.length ? `  missing: ${c.miss.join(', ')}` : ''}`);
  }
  return out.join('\n');
}
