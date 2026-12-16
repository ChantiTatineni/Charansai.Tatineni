// Resume JSON to an ATS-friendly one-page DOCX (single column, real text, no
// tables or text boxes), then PDF through LibreOffice when it is installed.
import { writeFileSync, mkdirSync, mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Document, Packer, Paragraph, TextRun, ExternalHyperlink, TabStopType, AlignmentType, BorderStyle } from 'docx';
import { stripMarkup } from './text.mjs';
import { writeLatex, compileLatex } from './latex.mjs';

export const DEFAULT_STYLE = { font: 'Times New Roman', size: 10.5, headingSize: 11.5, nameSize: 16, marginsPt: { top: 24, bottom: 20, left: 40, right: 40 } };
const TW = 20; // twips per point

export function buildDocument(resume, style = {}) {
  const S = { ...DEFAULT_STYLE, ...style, marginsPt: { ...DEFAULT_STYLE.marginsPt, ...(style.marginsPt || {}) } };
  const half = (pt) => Math.round(pt * 2);
  const right = Math.round((612 - S.marginsPt.left - S.marginsPt.right) * TW);
  const runs = (text, o = {}) => String(text ?? '').split('**').map((part, i) => new TextRun({ text: part, bold: o.bold || i % 2 === 1, italics: o.italic, size: half(o.size || S.size) }));
  const heading = (t) => new Paragraph({
    children: [new TextRun({ text: t.toUpperCase(), bold: true, size: half(S.headingSize) })],
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000', space: 1 } },
    spacing: { before: 5 * TW, after: 2 * TW }, keepNext: true,
  });
  const two = (l, r, o = {}) => new Paragraph({
    tabStops: [{ type: TabStopType.RIGHT, position: right }], keepNext: true,
    children: [...runs(l, o), new TextRun({ text: `\t${r || ''}`, bold: o.bold, italics: o.italic, size: half(S.size) })],
  });
  const bullet = (t) => new Paragraph({
    alignment: AlignmentType.JUSTIFIED, indent: { left: 12 * TW, hanging: 12 * TW },
    tabStops: [{ type: TabStopType.LEFT, position: 12 * TW }],
    children: [new TextRun({ text: '•\t', size: half(S.size) }), ...runs(t)],
  });
  const link = (item) => {
    const t = item.trim();
    const url = /@/.test(t) ? `mailto:${t}` : /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(t) ? (t.startsWith('http') ? t : `https://${t}`) : null;
    const run = new TextRun({ text: t, size: half(S.size) });
    return url ? new ExternalHyperlink({ link: url, children: [run] }) : run;
  };

  const kids = [];
  kids.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: resume.name, bold: true, size: half(S.nameSize) })] }));
  if (resume.contact?.length) {
    const c = [];
    resume.contact.forEach((item, i) => { if (i) c.push(new TextRun({ text: ' | ', size: half(S.size) })); c.push(link(item)); });
    kids.push(new Paragraph({ alignment: AlignmentType.CENTER, children: c, spacing: { after: 2 * TW } }));
  }
  if (resume.summary) { kids.push(heading(resume.sections?.summary || 'Summary')); kids.push(new Paragraph({ alignment: AlignmentType.JUSTIFIED, children: runs(resume.summary) })); }
  const order = resume.order || ['education', 'experience', 'projects', 'skills', 'certifications'];
  for (const sec of order) {
    if (sec === 'education' && resume.education?.length) {
      kids.push(heading(resume.sections?.education || 'Education'));
      for (const e of resume.education) {
        kids.push(two(e.school, e.location, { bold: true }));
        kids.push(two(e.degree, e.dates, { italic: true }));
        for (const n of e.notes || []) kids.push(bullet(n));
      }
    }
    if (sec === 'experience' && resume.experience?.length) {
      kids.push(heading(resume.sections?.experience || 'Experience'));
      for (const r of resume.experience) {
        kids.push(two(r.title, r.dates, { bold: true }));
        kids.push(two(r.company, r.location, { italic: true }));
        for (const b of r.bullets || []) kids.push(bullet(b));
      }
    }
    if (sec === 'projects' && resume.projects?.length) {
      kids.push(heading(resume.sections?.projects || 'Projects'));
      for (const p of resume.projects) {
        kids.push(two(p.tools ? `**${p.name}** | ${p.tools}` : `**${p.name}**`, p.dates || ''));
        for (const b of p.bullets || []) kids.push(bullet(b));
      }
    }
    if (sec === 'skills' && resume.skills?.length) {
      kids.push(heading(resume.sections?.skills || 'Technical Skills'));
      for (const [k, v] of resume.skills) kids.push(new Paragraph({ children: [new TextRun({ text: `${k}: `, bold: true, size: half(S.size) }), ...runs(v)] }));
    }
    if (sec === 'certifications' && resume.certifications?.length) {
      kids.push(heading(resume.sections?.certifications || 'Certifications'));
      for (const c of resume.certifications) kids.push(bullet(c));
    }
  }
  return new Document({
    creator: resume.name, title: `${resume.name} Resume`,
    styles: { default: { document: { run: { font: S.font, size: half(S.size) }, paragraph: { spacing: { before: 0, after: 0 } } } } },
    sections: [{ properties: { page: { size: { width: 612 * TW, height: 792 * TW }, margin: { top: S.marginsPt.top * TW, bottom: S.marginsPt.bottom * TW, left: S.marginsPt.left * TW, right: S.marginsPt.right * TW } } }, children: kids }],
  });
}

// The "Jake's Resume" layout in Word: same structure as the LaTeX version, set
// in Cambria (ships with Word; Computer Modern does not). Tab stops instead of
// tables, so ATS parsers read every line in order.
export function buildJakeDocument(resume, style = {}) {
  const font = style.docxFont || 'Cambria';
  const half = (pt) => Math.round(pt * 2);
  const IN = 1440;
  const indent = Math.round(0.15 * IN);
  const right = Math.round(7.4 * IN);
  // Keep a number on the same line as its unit ("1.8 kg", "9 to 5").
  const glue = (t) => t.replace(/(\d[\d.,]*[%+]?) (?=[A-Za-z0-9$])/g, '$1\u00A0').replace(/\b(to|from) (?=\d)/g, '$1\u00A0');
  const rich = (text, o = {}) => {
    const parts = glue(String(text ?? '')).split('**');
    return parts.map((part, i) => new TextRun({ text: part, bold: o.bold || i % 2 === 1, italics: o.italic, size: half(o.size || 10), font })).filter((r, i) => parts[i] !== '');
  };
  const heading = (t) => new Paragraph({
    children: [new TextRun({ text: t, smallCaps: true, size: half(12), font })],
    border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: '000000', space: 1 } },
    spacing: { before: 100, after: 70 }, keepNext: true,
  });
  const two = (l, r, o = {}) => new Paragraph({
    indent: { left: indent }, tabStops: [{ type: TabStopType.RIGHT, position: right }], keepNext: true, spacing: { before: o.before || 0 },
    children: [...rich(l, o), new TextRun({ text: `\t${r || ''}`, italics: o.italicRight ?? o.italic, size: half(o.size || 10), font })],
  });
  const bullet = (t) => new Paragraph({
    indent: { left: indent + 360, hanging: 180 }, tabStops: [{ type: TabStopType.LEFT, position: indent + 360 }],
    spacing: { after: 10 },
    children: [new TextRun({ text: '•\t', size: half(8), font }), ...rich(t, { size: 10 })],
  });
  const link = (item) => {
    const t = item.trim();
    const isPhone = /^\+?[\d\s().-]+$/.test(t);
    const url = /@/.test(t) ? `mailto:${t}` : !isPhone && /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(t) ? (t.startsWith('http') ? t : `https://${t}`) : null;
    const run = new TextRun({ text: t, size: half(10), font, underline: url ? {} : undefined });
    return url ? new ExternalHyperlink({ link: url, children: [run] }) : run;
  };

  const kids = [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: resume.name, bold: true, size: half(20.7), font })] })];
  if (resume.contact?.length) {
    const c = [];
    resume.contact.forEach((item, i) => { if (i) c.push(new TextRun({ text: ' | ', size: half(10), font })); c.push(link(item)); });
    kids.push(new Paragraph({ alignment: AlignmentType.CENTER, children: c, spacing: { after: 40 } }));
  }
  if (resume.summary) { kids.push(heading(resume.sections?.summary || 'Summary')); kids.push(new Paragraph({ indent: { left: indent }, alignment: AlignmentType.JUSTIFIED, children: rich(resume.summary) })); }
  for (const sec of resume.order || ['education', 'experience', 'projects', 'skills', 'certifications']) {
    if (sec === 'education' && resume.education?.length) {
      kids.push(heading(resume.sections?.education || 'Education'));
      for (const e of resume.education) {
        kids.push(two(`**${e.school}**`, e.location, { size: 11, italicRight: false }));
        kids.push(two(e.degree, e.dates, { italic: true }));
        for (const n of e.notes || []) kids.push(bullet(n));
      }
    }
    if (sec === 'experience' && resume.experience?.length) {
      kids.push(heading(resume.sections?.experience || 'Experience'));
      resume.experience.forEach((r, i) => {
        kids.push(two(`**${r.title}**`, r.dates, { size: 11, italicRight: false, before: i ? 40 : 0 }));
        kids.push(two(r.company, r.location, { italic: true }));
        for (const b of r.bullets || []) kids.push(bullet(b));
      });
    }
    if (sec === 'projects' && resume.projects?.length) {
      kids.push(heading(resume.sections?.projects || 'Projects'));
      resume.projects.forEach((p, i) => {
        kids.push(new Paragraph({
          indent: { left: indent }, tabStops: [{ type: TabStopType.RIGHT, position: right }], keepNext: true, spacing: { before: i ? 100 : 0 },
          children: [new TextRun({ text: p.name, bold: true, size: half(10), font }),
            ...(p.tools ? [new TextRun({ text: ' | ', size: half(10), font }), new TextRun({ text: p.tools, italics: true, size: half(10), font })] : []),
            new TextRun({ text: `\t${p.dates || ''}`, size: half(10), font })],
        }));
        for (const b of p.bullets || []) kids.push(bullet(b));
      });
    }
    if (sec === 'skills' && resume.skills?.length) {
      kids.push(heading(resume.sections?.skills || 'Technical Skills'));
      const col = Math.round(1.25 * IN);
      for (const [k, v] of resume.skills) {
        kids.push(new Paragraph({
          indent: { left: col + 200, hanging: col + 200 }, tabStops: [{ type: TabStopType.LEFT, position: col }, { type: TabStopType.LEFT, position: col + 200 }],
          children: [new TextRun({ text: k, bold: true, size: half(10), font }), new TextRun({ text: '\t:\t', size: half(10), font }), ...rich(v)],
        }));
      }
    }
    if (sec === 'certifications' && resume.certifications?.length) {
      kids.push(heading(resume.sections?.certifications || 'Certifications'));
      for (const c of resume.certifications) kids.push(bullet(c));
    }
  }
  return new Document({
    creator: resume.name, title: `${resume.name} Resume`,
    styles: { default: { document: { run: { font, size: half(10) }, paragraph: { spacing: { before: 0, after: 0, line: 252 } } } } },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: Math.round(0.5 * IN), bottom: Math.round(0.3 * IN), left: Math.round(0.5 * IN), right: Math.round(0.5 * IN) } } }, children: kids }],
  });
}

// Plain text in reading order: what an ATS parser should extract.
export function resumeText(resume) {
  const out = [resume.name, (resume.contact || []).join(' | ')];
  if (resume.summary) out.push('', 'SUMMARY', stripMarkup(resume.summary));
  for (const sec of resume.order || ['education', 'experience', 'projects', 'skills', 'certifications']) {
    if (sec === 'education' && resume.education?.length) {
      out.push('', 'EDUCATION');
      for (const e of resume.education) { out.push(`${e.school}, ${e.location}`, `${e.degree}, ${e.dates}`); for (const n of e.notes || []) out.push(`• ${stripMarkup(n)}`); }
    }
    if (sec === 'experience' && resume.experience?.length) {
      out.push('', 'EXPERIENCE');
      for (const r of resume.experience) { out.push(`${r.title}, ${r.dates}`, `${r.company}, ${r.location}`); for (const b of r.bullets || []) out.push(`• ${stripMarkup(b)}`); }
    }
    if (sec === 'projects' && resume.projects?.length) { out.push('', 'PROJECTS'); for (const p of resume.projects) { out.push(`${p.name}${p.tools ? ` | ${p.tools}` : ''}${p.dates ? `, ${p.dates}` : ''}`); for (const b of p.bullets || []) out.push(`• ${stripMarkup(b)}`); } }
    if (sec === 'skills' && resume.skills?.length) { out.push('', 'TECHNICAL SKILLS'); for (const [k, v] of resume.skills) out.push(`${k}: ${stripMarkup(v)}`); }
    if (sec === 'certifications' && resume.certifications?.length) { out.push('', 'CERTIFICATIONS'); for (const c of resume.certifications) out.push(`• ${c}`); }
  }
  return out.join('\n') + '\n';
}

function have(cmd) {
  try { execFileSync(cmd, ['--version'], { stdio: 'ignore', timeout: 20000 }); return true; } catch { return false; }
}
export const sofficeBin = () => ['soffice', 'libreoffice'].find(have) || null;

export function pageCount(pdf) {
  try {
    const info = execFileSync('pdfinfo', [pdf], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const m = info.match(/^Pages:\s+(\d+)/m); if (m) return Number(m[1]);
  } catch { /* fall back to counting page objects */ }
  return (readFileSync(pdf, 'latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
}

export function toPdf(docx, outDir) {
  const bin = sofficeBin();
  if (!bin) return { pdf: null, reason: 'LibreOffice (soffice) is not installed; DOCX only' };
  const profile = mkdtempSync(join(tmpdir(), 'hive-lo-'));
  try {
    execFileSync(bin, [`-env:UserInstallation=${pathToFileURL(profile).href}`, '--headless', '--convert-to', 'pdf', '--outdir', outDir, docx],
      { stdio: 'ignore', timeout: 180000 });
  } finally { rmSync(profile, { recursive: true, force: true }); }
  const pdf = join(outDir, basename(docx).replace(/\.docx$/i, '.pdf'));
  return existsSync(pdf) ? { pdf, pages: pageCount(pdf) } : { pdf: null, reason: 'conversion produced no PDF' };
}

// format "latex" (the Jake's Resume layout, compiled with pdflatex) or "docx"
// (Times New Roman, PDF through LibreOffice). Both always write DOCX and TXT.
export async function build(resume, { outDir, base, pdf = true, style, format = 'docx' } = {}) {
  mkdirSync(outDir, { recursive: true });
  const docx = join(outDir, `${base}.docx`);
  writeFileSync(docx, await Packer.toBuffer(format === 'latex' ? buildJakeDocument(resume, style) : buildDocument(resume, style)));
  const txt = join(outDir, `${base}.txt`);
  writeFileSync(txt, resumeText(resume));
  const res = { docx, txt, format };
  if (format === 'latex') {
    res.tex = writeLatex(resume, outDir, base);
    if (pdf) Object.assign(res, compileLatex(res.tex, outDir));
  } else if (pdf) Object.assign(res, toPdf(docx, outDir));
  return res;
}
