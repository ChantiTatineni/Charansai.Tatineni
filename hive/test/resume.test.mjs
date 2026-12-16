import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { parseResumeText } from '../src/resume/parse.mjs';
import { requirementLines, keywords, score } from '../src/resume/match.mjs';
import { lint } from '../src/resume/lint.mjs';
import { metrics, sentenceCount, stem, containsPhrase } from '../src/resume/text.mjs';
import { build, sofficeBin } from '../src/resume/render.mjs';

// A made-up person: tests never carry the owner's real details.
const BASE = `Alex Example
(555) 010-0000 | alex@example.com | linkedin.com/in/alexexample
EDUCATION
State University — College of Engineering Columbus, OH
Bachelor of Science in Mechanical Engineering Aug 2015 – May 2019
EXPERIENCE
Mechanical Design Engineer Jun 2021 – Present
Acme Machines Inc. St. Louis, MO
● Designed 40+ fixtures in SolidWorks for machining cells, cutting setup time
25% across 3 plants.
● Prepared 120+ detailed drawings with GD&T for weldments and sheet metal parts.
● Ran FEA on brackets, reducing weight 8% at 12 kN load.
● Led DFMEA reviews with suppliers, closing 15 corrective actions.
Design Engineer Jul 2019 – May 2021
Contract Engineering LLC Remote
● Modeled 30 trailer subframe assemblies for an OEM client in Creo.
● Validated welds with hand calculations and fatigue analysis.
● Released 60 ECNs through PDM with zero rework.
● Supported prototype builds on the shop floor.
PROJECTS
Formula Car Chassis | CATIA V5, ANSYS
● Designed a tubular chassis and ran ANSYS FEA on torsion cases.
TECHNICAL SKILLS
CAD & PLM: SolidWorks, Creo, CATIA V5, PDM, GD&T (ASME Y14.5)
Analysis: FEA, Fatigue Analysis, Hand Calculations
`;

const JD = `Mechanical Engineer
Company Information
We are a Fortune 500 truck maker founded in 1905 with offices everywhere in the world.
Job Responsibilities
* Apply knowledge of stress analysis and FEA.
* Apply knowledge and skills in Creo and Windchill functionality.
* Manage supplier activities related to design and manufacture of components.
* Up to 10% travel is to be expected.
Required Qualifications
* Bachelor's Degree in Mechanical Engineering or related field.
General Description of Benefits
* 401k with up to a 5% company match and medical, dental, and vision plans.
`;

test('imports a pasted resume: roles, wrapped bullets, places, skills', () => {
  const r = parseResumeText(BASE);
  assert.equal(r.name, 'Alex Example');
  assert.deepEqual(r.contact, ['(555) 010-0000', 'alex@example.com', 'linkedin.com/in/alexexample']);
  assert.equal(r.education[0].school, 'State University — College of Engineering');
  assert.equal(r.education[0].location, 'Columbus, OH');
  assert.equal(r.education[0].dates, 'Aug 2015 – May 2019');
  assert.equal(r.experience.length, 2);
  assert.equal(r.experience[0].company, 'Acme Machines Inc.');
  assert.equal(r.experience[0].location, 'St. Louis, MO');
  assert.equal(r.experience[1].location, 'Remote');
  assert.match(r.experience[0].bullets[0], /setup time 25% across 3 plants\.$/);
  assert.equal(r.experience[0].bullets.length, 4);
  assert.equal(r.projects[0].tools, 'CATIA V5, ANSYS');
  assert.equal(r.skills[0][0], 'CAD & PLM');
});

test('text helpers: metrics skip 3D/8D/V5/years, sentences skip abbreviations', () => {
  assert.deepEqual(metrics('Cut 35% on 250+ parts, ±0.5 mm, $240, 20-unit recall, 2,000 psi in 3D, 8D, V5, Y14.5, 2019'),
    ['35', '250', '0.5', '240', '20', '2000']);
  assert.equal(sentenceCount('Worked in St. Louis, MO on 0.03 mm parts.'), 1);
  assert.equal(sentenceCount('Did one thing. Did another.'), 2);
  assert.equal(stem('designing'), stem('designs'));
  assert.ok(containsPhrase('ran finite element analyses', 'Finite Element Analysis'));
});

test('JD analysis drops company blurb, benefits and travel; tiers tools', () => {
  const reqs = requirementLines(JD).map((r) => r.text);
  assert.ok(reqs.some((r) => /Windchill/.test(r)));
  assert.ok(!reqs.some((r) => /Fortune|401k|travel/i.test(r)), reqs.join(' / '));
  const k = keywords(JD);
  for (const t of ['Creo', 'Windchill', 'FEA', 'Stress Analysis']) assert.ok(k[1].includes(t), `${t} in tier 1: ${k[1]}`);
});

test('score rises when the resume mirrors the JD', () => {
  const base = parseResumeText(BASE);
  const before = score(JD, base);
  const tailored = structuredClone(base);
  tailored.experience[0].bullets[2] = 'Applied knowledge of stress analysis and FEA on brackets, reducing weight 8% at 12 kN load.';
  tailored.experience[1].bullets[0] = 'Applied knowledge and skills in Creo functionality to model 30 trailer subframe assemblies for an OEM client.';
  const after = score(JD, tailored);
  assert.ok(after.stemmed > before.stemmed, `${before.stemmed} -> ${after.stemmed}`);
  assert.ok(after.atsScore > before.atsScore);
  assert.ok(after.coverage[1].miss.includes('Windchill'), 'an unconfirmed tool stays reported as missing');
});

test('lint passes the honest base and enforces length and bullet counts', () => {
  const profile = parseResumeText(BASE);
  assert.deepEqual(lint(profile, { profile }).errors, []);
  const r = structuredClone(profile);
  r.experience[0].bullets.push('Extra bullet one.', 'Extra bullet two.');
  r.experience[1].bullets[0] = `${'word '.repeat(33).trim()}.`;
  r.experience[1].bullets[1] = 'Validated welds. Also did fatigue analysis.';
  const where = lint(r, { profile }).errors.map((e) => `${e.where} ${e.msg}`);
  assert.ok(where.some((e) => /^E1 6 bullets/.test(e)), where.join('\n'));
  assert.ok(where.some((e) => /^E2B1 33 words/.test(e)));
  assert.ok(where.some((e) => /^E2B2 more than one sentence/.test(e)));
});

test('lint blocks invented numbers, tools, titles and NDA names; facts unlock them', () => {
  const profile = { ...parseResumeText(BASE), facts: [], confidential: [{ name: 'Initech Haulers', alias: 'an OEM client' }] };
  const r = structuredClone(profile);
  r.experience[0].title = 'Senior Mechanical Design Engineer';
  r.experience[0].bullets[0] = 'Designed 40+ fixtures in SolidWorks and Windchill, cutting setup time 45% across 3 plants.';
  r.experience[1].bullets[0] = 'Modeled 30 trailer subframe assemblies for Initech Haulers in Creo.';
  const msgs = lint(r, { profile }).errors.map((e) => `${e.where} ${e.msg}`).join('\n');
  assert.match(msgs, /confidential "Initech Haulers" must not appear; write "an OEM client"/);
  assert.match(msgs, /E1 title "Senior Mechanical Design Engineer" differs/);
  assert.match(msgs, /E1B1 number 45 is not in this role's record/);
  assert.match(msgs, /E1B1 "Windchill" is not in your profile/);
  // A number from another role does not transfer: 60 belongs to role 2.
  r.experience[0].bullets[0] = 'Designed 60 fixtures in SolidWorks for machining cells.';
  assert.match(lint(r, { profile }).errors.map((e) => e.msg).join('\n'), /number 60/);

  const fixed = structuredClone(profile);
  fixed.experience[0].bullets[0] = 'Designed 40+ fixtures in SolidWorks, releasing them through Windchill and cutting setup time 45% across 3 plants.';
  profile.facts.push({ text: 'Released fixture designs through Windchill PLM', role: 'Acme Machines Inc.' }, { text: 'Setup time fell 45% after the second fixture revision', role: 'Acme Machines Inc.' });
  assert.deepEqual(lint(fixed, { profile }).errors, []);
});

test('build writes DOCX and ATS text; PDF is one page when LibreOffice exists', { timeout: 240000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'hive-resume-'));
  const resume = parseResumeText(BASE);
  const soffice = sofficeBin();
  const res = await build(resume, { outDir: dir, base: 'Alex_Resume', pdf: Boolean(soffice) });
  assert.equal(readFileSync(res.docx).subarray(0, 2).toString(), 'PK');
  const txt = readFileSync(res.txt, 'utf8');
  assert.match(txt, /^Alex Example\n/);
  assert.match(txt, /• Ran FEA on brackets/);
  if (!soffice) { t.diagnostic('LibreOffice not installed: PDF conversion not exercised'); return; }
  assert.ok(existsSync(res.pdf));
  assert.equal(res.pages, 1);
});

test('hive resume CLI: import, fact, new, check (exit 1 on a dishonest edit)', { timeout: 240000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'hive-resume-cli-'));
  const env = { ...process.env, HIVE_RESUME_PROFILE: join(dir, 'private', 'profile.json'), HIVE_RESUME_OUT: join(dir, 'jobs') };
  const cli = (...a) => spawnSync(process.execPath, ['--no-warnings', 'src/cli.mjs', 'resume', ...a], { env, encoding: 'utf8' });
  writeFileSync(join(dir, 'base.txt'), BASE);
  assert.match(cli('import', join(dir, 'base.txt')).stdout, /2 roles/);
  assert.equal(cli('import', join(dir, 'base.txt')).status, 1, 'refuses to overwrite without --force');
  assert.match(cli('fact', 'add', 'Used Windchill daily', '--role', 'Acme Machines Inc.').stdout, /Fact 1/);
  const job = JSON.parse(cli('new', 'Peterbuilt', '--role', 'Interiors Engineer', '--json').stdout);
  writeFileSync(job.jd, JD);
  const draft = JSON.parse(readFileSync(job.resume, 'utf8'));
  assert.equal(draft.facts, undefined, 'facts stay in the private profile');
  const ok = cli('check', job.jd, job.resume, '--no-pdf');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /keyword score/);
  draft.experience[0].bullets[0] = 'Designed 400+ fixtures in SolidWorks.';
  writeFileSync(job.resume, JSON.stringify(draft));
  const bad = cli('check', job.jd, job.resume, '--no-pdf');
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /number 400/);
  assert.ok(execFileSync('ls', [job.dir]).toString().includes('Alex_Example_Resume_Peterbuilt_Interiors_Engineer.docx'));
});

test('LaTeX (Jake layout): escapes specials, bolds markup, compiles to one page when TeX exists', { timeout: 240000 }, async (t) => {
  const { resumeToLatex, tex, latexEngine } = await import('../src/resume/latex.mjs');
  assert.equal(tex('GD&T 35% $240 R_1 #2 ±0.5 – x'), 'GD\\&T 35\\% \\$240 R\\_1 \\#2 $\\pm$0.5 -- x');
  const r = parseResumeText(BASE);
  r.experience[0].bullets[0] = 'Cut setup time **25%** across 3 plants.';
  const src = resumeToLatex(r);
  assert.match(src, /\\resumeSubheading\{Mechanical Design Engineer\}\{Jun 2021 -- Present\}\{Acme Machines Inc\.\}\{St\. Louis, MO\}/);
  assert.match(src, /\\resumeItem\{Cut setup time \\textbf\{25\\%\} across 3 plants\.\}/);
  assert.match(src, /\\href\{mailto:alex@example.com\}/);
  assert.match(src, /\\pdfgentounicode=1/, 'text stays extractable for ATS parsers');
  assert.doesNotMatch(src, /titlesec|fullpage|marvosym/, 'only packages every TeX install has');
  if (!latexEngine()) { t.diagnostic('no pdflatex/tectonic: LaTeX compile not exercised'); return; }
  const dir = mkdtempSync(join(tmpdir(), 'hive-tex-test-'));
  const res = await build(r, { outDir: dir, base: 'Alex_Resume', format: 'latex' });
  assert.ok(res.tex && existsSync(res.pdf), res.reason);
  assert.equal(res.pages, 1);
});
