// Strips likely secrets before anything is written to traces or sent to chat.
const PATTERNS = [
  /sk-ant-[A-Za-z0-9_-]{10,}/g,
  /sk-[A-Za-z0-9]{20,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /xox[abprs]-[A-Za-z0-9-]{10,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /AIza[0-9A-Za-z_-]{30,}/g,
  /\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/g, // Telegram bot token
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, // JWT
];
const ASSIGN = /\b([A-Za-z0-9_]*(?:pass(?:word)?|secret|token|api[_-]?key|auth)[A-Za-z0-9_]*)\s*([=:])\s*("[^"]*"|'[^']*'|[^\s&;]+)/gi;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g;

export function redact(text) {
  if (text == null) return text;
  let s = String(text);
  for (const re of PATTERNS) s = s.replace(re, '[REDACTED]');
  s = s.replace(BEARER, '$1 [REDACTED]');
  s = s.replace(ASSIGN, (_m, k, sep) => `${k}${sep}[REDACTED]`);
  return s;
}
