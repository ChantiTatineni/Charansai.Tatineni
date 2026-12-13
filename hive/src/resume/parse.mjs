// Turns a plain-text resume (as copied from a PDF or Word file) into resume
// JSON. It is a starting point: check the result and fix anything it misread.

const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?';
const DATE = `(?:${MONTH}\\s+\\d{4}|\\d{4})`;
const DATES = new RegExp(`\\s*(${DATE}\\s*[–—-]\\s*(?:${DATE}|Present|Current|Now)|${DATE})\\s*$`, 'i');
const BULLET = /^\s*[•●▪◦*·‣–-]\s*/;
const SECTIONS = [
  ['summary', /^(PROFESSIONAL\s+)?(SUMMARY|PROFILE|OBJECTIVE)$/i],
  ['education', /^EDUCATION$/i],
  ['experience', /^((PROFESSIONAL|WORK|RELEVANT)\s+)?EXPERIENCE$/i],
  ['projects', /^(ACADEMIC\s+|KEY\s+)?PROJECTS$/i],
  ['skills', /^(TECHNICAL\s+|CORE\s+)?(SKILLS|COMPETENCIES)$/i],
  ['certifications', /^(CERTIFICATIONS?|LICENSES?)(\s*(&|AND)\s*(CERTIFICATIONS?|LICENSES?))?$/i],
];
const PLACES = /(?:\s+|^)((?:[A-Z][a-zA-Z.]*\s){0,2}[A-Z][a-zA-Z.]*,\s*[A-Z]{2}|Remote|India|USA|Canada|Germany|Mexico|UK|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming)\s*$/;

function splitPlace(line) {
  const m = line.match(PLACES);
  if (!m) return [line.trim(), ''];
  let place = m[1].trim();
  let rest = line.slice(0, line.length - m[0].length).trim();
  // "University of Dayton — College of Engineering Dayton, OH": keep the city
  // to one or two words, never swallowing the organisation's name.
  const city = place.match(/^((?:[A-Z][a-zA-Z.]*\s){0,2})([A-Z][a-zA-Z.]*,\s*[A-Z]{2})$/);
  if (city && city[1]) {
    const lead = city[1].trim().split(/\s+/);
    const keep = lead.filter((w, i) => i === lead.length - 1 && /\.$/.test(w));
    rest = `${rest} ${lead.slice(0, lead.length - keep.length).join(' ')}`.trim();
    place = [...keep, city[2]].join(' ');
  }
  return [rest, place];
}

export function parseResumeText(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
  const r = { name: '', contact: [], summary: '', education: [], experience: [], projects: [], skills: [], certifications: [] };
  let section = 'header';
  let last = null; // where continuation lines go
  let expect = null; // 'company' after a role title, 'degree' after a school
  for (const raw of lines) {
    const line = raw.trim();
    const sec = SECTIONS.find(([, re]) => re.test(line));
    if (sec) { section = sec[0]; last = null; expect = null; continue; }
    if (section === 'header') {
      if (!r.name) r.name = line;
      else r.contact.push(...line.split(/\s*[|•·]\s*/).filter(Boolean));
      continue;
    }
    if (section === 'summary') { r.summary = `${r.summary} ${line}`.trim(); continue; }
    if (section === 'skills') {
      const m = line.match(/^([^:]{2,40}):\s*(.*)$/);
      if (m) { r.skills.push([m[1].trim(), m[2].trim()]); } else if (r.skills.length) {
        const s = r.skills[r.skills.length - 1]; s[1] = `${s[1]} ${line.replace(BULLET, '')}`.trim();
      } else r.skills.push(['Skills', line.replace(BULLET, '')]);
      continue;
    }
    if (section === 'certifications') { r.certifications.push(line.replace(BULLET, '')); continue; }
    const isBullet = BULLET.test(line);
    const dated = line.match(DATES);
    if (section === 'education') {
      if (expect === 'degree' && dated) {
        const e = r.education[r.education.length - 1];
        e.degree = line.slice(0, dated.index).trim(); e.dates = dated[1].trim(); expect = null; continue;
      }
      if (isBullet && r.education.length) { (r.education[r.education.length - 1].notes ||= []).push(line.replace(BULLET, '')); continue; }
      const [school, location] = splitPlace(dated ? line.slice(0, dated.index) : line);
      r.education.push({ school, location, degree: '', dates: dated ? dated[1].trim() : '' });
      expect = 'degree';
      continue;
    }
    if (section === 'experience') {
      if (isBullet) { const role = r.experience[r.experience.length - 1]; if (role) { role.bullets.push(line.replace(BULLET, '')); last = role.bullets; } continue; }
      if (expect === 'company') {
        const [company, location] = splitPlace(line);
        Object.assign(r.experience[r.experience.length - 1], { company, location }); expect = null; continue;
      }
      if (dated) {
        r.experience.push({ title: line.slice(0, dated.index).trim(), dates: dated[1].trim(), company: '', location: '', bullets: [] });
        expect = 'company'; last = null; continue;
      }
      if (last && last.length) { last[last.length - 1] = `${last[last.length - 1]} ${line}`; continue; }
      continue;
    }
    if (section === 'projects') {
      if (isBullet) { const p = r.projects[r.projects.length - 1]; if (p) { p.bullets.push(line.replace(BULLET, '')); last = p.bullets; } continue; }
      if (last && last.length && !line.includes('|')) { last[last.length - 1] = `${last[last.length - 1]} ${line}`; continue; }
      const [name, ...tools] = line.split('|').map((s) => s.trim());
      r.projects.push({ name, tools: tools.join(' | '), bullets: [] }); last = null;
    }
  }
  for (const role of [...r.experience, ...r.projects]) role.bullets = role.bullets.map((b) => b.replace(/\s+/g, ' ').trim());
  return r;
}
