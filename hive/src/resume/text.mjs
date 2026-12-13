// Text helpers shared by the resume tools: tokens, a light stemmer, stop words
// and the engineering lexicon used for keyword tiers and honesty checks.

export const STOP = new Set(`a about above across after again against all also am an and any are as at be been being
both but by can could did do does doing during each either etc every few for from further had has have having he her
here hers him his how i if in into is it its itself just may me might more most must my no nor not of off on once only
or other our ours out over own per same she should so some such than that the their theirs them then there these they
this those through to too under until up upon us very via was we well were what when where which while who whom why
will with within without would you your yours including include includes using use used ability able strong excellent
proven related relevant various other others work working new existing year years plus preferred required requires
responsible responsibilities duties position role candidate candidates job team company`.split(/\s+/));

// Terms an applicant tracking system looks for in engineering roles. Keys are
// lowercase phrases; the value is how the term is usually written.
export const LEXICON = Object.fromEntries(`SolidWorks|Creo|Windchill|AutoCAD|Autodesk Inventor|Inventor|CATIA|CATIA V5|Siemens NX|NX|
Teamcenter|Fusion 360|DraftSight|Onshape|ANSYS|Abaqus|HyperMesh|FEA|Finite Element Analysis|CFD|GD&T|ASME Y14.5|
Tolerance Stack-Up|Tolerance Analysis|DFM|DFA|DFMEA|PFMEA|FMEA|APQP|PPAP|8D|5-Why|Root Cause Analysis|Six Sigma|
Lean|Lean Six Sigma|5S|Kaizen|Continuous Improvement|CNC|CNC Machining|Machining|Sheet Metal|Weldments|Welding|Castings|
Casting Design|Injection Molding|Plastic Injection Molding|Stamping|Body in White|BIW|Interiors|Plastics|Composites|
BOM|Bill of Materials|ECN|ECO|ECR|ERP|SAP|PDM|PLM|Vault|PDM Works|MATLAB|Simulink|LabVIEW|PLC|PLCs|Arduino|
Hydraulics|Pneumatics|Prototyping|Prototype|Fixtures|Tooling|Jigs|Stress Analysis|Fatigue Analysis|Hand Calculations|
Materials|Manufacturing Processes|Design Reviews|Cost Reduction|Value Engineering|Project Management|Supplier Management|
Quality Assurance|First Article Inspection|FAI|CMM|Blueprints|Engineering Drawings|3D Modeling|3D Models|2D Drawings|
Detailed Drawings|Assembly|Assemblies|Microsoft Office|Excel|Python|Machine Design|Machine Tools|Product Development|
Design Validation|DVP&R|Testing|Commissioning|Routing|Work Instructions|Non-Conformance|Corrective Action|
Change Management|Mechanical Design|Electromechanical|Sensors|Ergonomics|Packaging|Cost Targets|Item Masters|
Kinematics|Vibration|Heat Transfer|Thermal Analysis|Rendering|DMAIC|SPC|MSA|ISO 9001|IATF 16949`
  .split('|').map((t) => t.trim()).filter(Boolean).map((t) => [t.toLowerCase(), t]));

const ABBREV = /\b(?:St|Dr|Mr|Ms|Mrs|Inc|Ltd|Co|Corp|Jr|Sr|vs|e\.g|i\.e|approx|No|U\.S)\.$/i;

export function stripMarkup(s) { return String(s ?? '').replace(/\*\*/g, ''); }

export function words(s) { return stripMarkup(s).trim().split(/\s+/).filter(Boolean); }

export function tokens(s) {
  return stripMarkup(s).toLowerCase()
    .replace(/[’']s\b/g, '')
    .split(/[^a-z0-9+#&.-]+/)
    .map((t) => t.replace(/^[.-]+|[.-]+$/g, ''))
    .filter(Boolean)
    .flatMap((t) => (/^[a-z]+-[a-z]+$/.test(t) && !LEXICON[t] ? t.split('-') : [t]));
}

export function stem(w) {
  if (w.length <= 4 || /\d|&/.test(w) || /sis$/.test(w)) return w;
  let s = w.replace(/yses$/, 'ysis');
  if (s !== w) return s;
  for (const [suf, rep] of [['ies', 'y'], ['ations', ''], ['ation', ''], ['ings', ''], ['ing', ''], ['ments', ''], ['ment', ''],
    ['ed', ''], ['es', ''], ['s', ''], ['ly', '']]) {
    if (s.endsWith(suf) && s.length - suf.length >= 3) { s = s.slice(0, -suf.length) + rep; break; }
  }
  if (s.endsWith('e') && s.length > 4) s = s.slice(0, -1);
  return s;
}

export const content = (s) => tokens(s).filter((t) => !STOP.has(t) && t.length > 1);

// Sentences in a bullet, ignoring abbreviations and decimals.
export function sentenceCount(s) {
  const parts = stripMarkup(s).trim().split(/(?<=[.!?])\s+(?=[A-Z])/);
  let n = 0; let carry = '';
  for (const p of parts) {
    carry = carry ? `${carry} ${p}` : p;
    if (!ABBREV.test(carry.split(/\s+/).slice(-1)[0])) { n++; carry = ''; }
  }
  return n + (carry ? 1 : 0);
}

// Does `phrase` occur in `text` as a run of stemmed tokens?
export function containsPhrase(text, phrase) {
  const hay = tokens(text).map(stem);
  const needle = tokens(phrase).map(stem);
  if (!needle.length) return false;
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

// Numbers that state a result or a scale (20, 35%, $240, 0.03, 2,000). Skips
// numbers glued to letters such as 3D, 8D, 5S, V5, Y14.5.
export function metrics(s) {
  const found = [];
  const re = /(?<![\w.])[$±]?(\d[\d,]*(?:\.\d+)?)(?![\w])|(?<![\w.])[$±]?(\d[\d,]*(?:\.\d+)?)(?=[%+]|-[a-z])/gi;
  for (const m of stripMarkup(s).matchAll(re)) {
    const raw = m[1] ?? m[2];
    const v = raw.replace(/,/g, '');
    if (!raw.includes(',') && /^(19|20)\d\d$/.test(v)) continue; // years
    found.push(v);
  }
  return [...new Set(found)];
}
