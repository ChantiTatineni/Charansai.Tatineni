// Resume JSON to LaTeX in the "Jake's Resume" layout (MIT, Jake Gutierrez,
// after sb2nov): Computer Modern, small-caps ruled headings, bold title with
// right-aligned dates, italic company and location, small bullets, and a
// skills table with aligned colons. It only needs packages every TeX Live,
// MiKTeX and Overleaf install has. pdflatex with glyphtounicode keeps the
// text extractable for applicant tracking systems.
import { writeFileSync, mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { pageCount } from './render.mjs';

const SPECIAL = { '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', $: '\\$', '#': '\\#', _: '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };

export function tex(s) {
  return String(s ?? '')
    .replace(/[\\&%$#_{}~^]/g, (c) => SPECIAL[c])
    .replace(/[–—]/g, '--')
    .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .replace(/°/g, '\\textdegree{}').replace(/±/g, '$\\pm$').replace(/•/g, '$\\bullet$');
}

// **bold** markup to \textbf, after escaping.
export const rich = (s) => String(s ?? '').split('**').map((part, i) => (i % 2 ? `\\textbf{${tex(part)}}` : tex(part))).join('');

function contactItem(item) {
  const t = String(item).trim();
  if (/@/.test(t)) return `\\href{mailto:${t}}{\\underline{${tex(t)}}}`;
  if (/^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(t) && !/^\+?[\d\s().-]+$/.test(t)) {
    return `\\href{${t.startsWith('http') ? t : `https://${t}`}}{\\underline{${tex(t)}}}`;
  }
  return tex(t);
}

const PREAMBLE = String.raw`\documentclass[letterpaper,11pt]{article}
\usepackage[letterpaper,left=0.5in,right=0.5in,top=0.5in,bottom=0.3in]{geometry}
\usepackage{latexsym}
\usepackage[usenames,dvipsnames]{xcolor}
\usepackage{verbatim}
\usepackage{enumitem}
\usepackage[hidelinks]{hyperref}
\usepackage{fancyhdr}
\usepackage[english]{babel}
\usepackage{array}
\usepackage{tabularx}
\input{glyphtounicode}
\pdfgentounicode=1

\pagestyle{fancy}
\fancyhf{}
\fancyfoot{}
\renewcommand{\headrulewidth}{0pt}
\renewcommand{\footrulewidth}{0pt}
\urlstyle{same}
\raggedbottom
\raggedright
\setlength{\tabcolsep}{0in}

% Section heading: small caps, large, with a rule underneath.
\newcommand{\resumeSection}[1]{\par\vspace{-2pt}\noindent{\scshape\raggedright\large #1}\par\vspace{1pt}\hrule height 0.4pt\vspace{-3pt}}

\newcommand{\resumeItem}[1]{\item\small{{#1 \vspace{-2pt}}}}
\newcommand{\resumeSubheading}[4]{
  \vspace{-2pt}\item
    \begin{tabular*}{0.97\textwidth}[t]{l@{\extracolsep{\fill}}r}
      \textbf{#1} & #2 \\
      \textit{\small#3} & \textit{\small #4} \\
    \end{tabular*}\vspace{-7pt}
}
\newcommand{\resumeProjectHeading}[2]{
    \item
    \begin{tabular*}{0.97\textwidth}{l@{\extracolsep{\fill}}r}
      \small#1 & #2 \\
    \end{tabular*}\vspace{-7pt}
}
\renewcommand\labelitemii{$\vcenter{\hbox{\tiny$\bullet$}}$}
\newcommand{\resumeSubHeadingListStart}{\begin{itemize}[leftmargin=0.15in, label={}]}
\newcommand{\resumeSubHeadingListEnd}{\end{itemize}}
\newcommand{\resumeItemListStart}{\begin{itemize}}
\newcommand{\resumeItemListEnd}{\end{itemize}\vspace{-5pt}}
`;

export function resumeToLatex(resume) {
  const L = [PREAMBLE, '\\begin{document}', '', '\\begin{center}', `    {\\huge \\textbf{${tex(resume.name)}}} \\\\ \\vspace{1pt}`];
  if (resume.contact?.length) L.push(`    \\small ${resume.contact.map(contactItem).join(' $|$ ')}`);
  L.push('\\end{center}', '');
  const head = (key, dflt) => `\\resumeSection{${tex(resume.sections?.[key] || dflt)}}`;
  const items = (bullets) => (bullets?.length ? ['      \\resumeItemListStart', ...bullets.map((b) => `        \\resumeItem{${rich(b)}}`), '      \\resumeItemListEnd'] : []);

  if (resume.summary) L.push(head('summary', 'Summary'), '\\resumeSubHeadingListStart', `  \\item\\small{${rich(resume.summary)}}`, '\\resumeSubHeadingListEnd', '');
  for (const sec of resume.order || ['education', 'experience', 'projects', 'skills', 'certifications']) {
    if (sec === 'education' && resume.education?.length) {
      L.push(head('education', 'Education'), '  \\resumeSubHeadingListStart');
      for (const e of resume.education) {
        L.push(`    \\resumeSubheading{${rich(e.school)}}{${tex(e.location)}}{${rich(e.degree)}}{${tex(e.dates)}}`, ...items(e.notes));
      }
      L.push('  \\resumeSubHeadingListEnd', '');
    }
    if (sec === 'experience' && resume.experience?.length) {
      L.push(head('experience', 'Experience'), '  \\resumeSubHeadingListStart');
      for (const r of resume.experience) L.push(`    \\resumeSubheading{${rich(r.title)}}{${tex(r.dates)}}{${rich(r.company)}}{${tex(r.location)}}`, ...items(r.bullets));
      L.push('  \\resumeSubHeadingListEnd', '');
    }
    if (sec === 'projects' && resume.projects?.length) {
      L.push(head('projects', 'Projects'), '    \\resumeSubHeadingListStart');
      resume.projects.forEach((p, i) => {
        if (i) L.push('      \\vspace{4pt}');
        L.push(`      \\resumeProjectHeading{\\textbf{${tex(p.name)}}${p.tools ? ` $|$ \\emph{${tex(p.tools)}}` : ''}}{${tex(p.dates || '')}}`, ...items(p.bullets));
      });
      L.push('    \\resumeSubHeadingListEnd', '');
    }
    if (sec === 'skills' && resume.skills?.length) {
      L.push(head('skills', 'Technical Skills'), '\\begin{itemize}[leftmargin=0in, label={}]', '  \\small{\\item{',
        '  \\begin{tabularx}{\\textwidth}{@{}l@{\\hspace{6pt}}l@{\\hspace{4pt}}>{\\raggedright\\arraybackslash}X@{}}');
      for (const [k, v] of resume.skills) L.push(`    \\textbf{${tex(k)}} & : & ${rich(v)} \\\\`);
      L.push('  \\end{tabularx}', '  }}', '\\end{itemize}', '');
    }
    if (sec === 'certifications' && resume.certifications?.length) {
      L.push(head('certifications', 'Certifications'), '\\begin{itemize}[leftmargin=0.15in, label={}]', '  \\resumeItemListStart',
        ...resume.certifications.map((c) => `    \\resumeItem{${rich(c)}}`), '  \\resumeItemListEnd', '\\end{itemize}', '');
    }
  }
  L.push('\\end{document}', '');
  return L.join('\n');
}

function have(cmd) {
  try { execFileSync(cmd, ['--version'], { stdio: 'ignore', timeout: 20000 }); return true; } catch { return false; }
}
export const latexEngine = () => ['pdflatex', 'tectonic'].find(have) || null;

// Compiles in a scratch directory so aux and log files never land beside the resume.
export function compileLatex(texPath, outDir) {
  const engine = latexEngine();
  if (!engine) return { pdf: null, reason: 'no pdflatex or tectonic: upload the .tex to Overleaf, or install TeX Live / MiKTeX' };
  const work = mkdtempSync(join(tmpdir(), 'hive-tex-'));
  const name = basename(texPath);
  try {
    copyFileSync(texPath, join(work, name));
    const args = engine === 'pdflatex' ? ['-interaction=nonstopmode', '-halt-on-error', name] : [name];
    try { execFileSync(engine, args, { cwd: work, stdio: 'pipe', timeout: 180000 }); } catch (err) {
      const log = String(err.stdout || '').split('\n').filter((l) => /^!|Error/.test(l)).slice(0, 3).join(' ');
      return { pdf: null, reason: `${engine} failed: ${log || err.message}` };
    }
    const pdf = join(outDir, name.replace(/\.tex$/, '.pdf'));
    copyFileSync(join(work, name.replace(/\.tex$/, '.pdf')), pdf);
    return { pdf, pages: pageCount(pdf), engine };
  } finally { rmSync(work, { recursive: true, force: true }); }
}

export function writeLatex(resume, outDir, base) {
  const texPath = join(outDir, `${base}.tex`);
  writeFileSync(texPath, resumeToLatex(resume));
  return texPath;
}

