// Turns a chat message into a hive action. Pure, so it is easy to test.
//   @security-auditor check the auth module     -> run that agent
//   /standup  /status  /approvals  /help        -> reports
//   /approve <id>  /deny <id>                   -> decide a pending approval
//   /hive <objective>                           -> Queen breaks it down and dispatches
//   /recall <query>                             -> search memory
//   /new                                        -> forget the chat's Claude session
//   anything else                               -> continue the conversation with the Queen
export const COMMANDS = ['standup', 'status', 'approvals', 'approve', 'deny', 'hive', 'recall', 'new', 'help', 'start'];

export function parseMessage(text, knownAgents = []) {
  const t = String(text || '').trim();
  if (!t) return { kind: 'empty' };

  const cmd = t.match(/^\/([a-z]+)(?:@\S+)?(?:\s+([\s\S]*))?$/i);
  if (cmd) {
    const name = cmd[1].toLowerCase();
    const arg = (cmd[2] || '').trim();
    if (!COMMANDS.includes(name)) return { kind: 'unknown-command', name };
    if ((name === 'approve' || name === 'deny') && !arg) return { kind: 'error', message: `usage: /${name} <approval-id>` };
    if ((name === 'hive' || name === 'recall') && !arg) return { kind: 'error', message: `usage: /${name} <text>` };
    return { kind: 'command', name: name === 'start' ? 'help' : name, arg };
  }

  const mention = t.match(/^@([a-z0-9][a-z0-9-]*)[\s,:]+([\s\S]+)$/i);
  if (mention) {
    const agent = mention[1].toLowerCase();
    if (knownAgents.length && !knownAgents.includes(agent)) {
      return { kind: 'error', message: `no agent named ${agent}. Agents: ${knownAgents.join(', ')}` };
    }
    return { kind: 'agent', agent, text: mention[2].trim() };
  }
  return { kind: 'chat', text: t };
}

export function isAllowed(userId, allowList) {
  if (!allowList || !allowList.length) return false; // closed by default
  return allowList.includes(String(userId));
}

export function chunk(text, size = 3500) {
  const s = String(text ?? '');
  if (s.length <= size) return [s];
  const parts = [];
  let rest = s;
  while (rest.length > size) {
    let cut = rest.lastIndexOf('\n', size);
    if (cut < size / 2) cut = size;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, '');
  }
  if (rest) parts.push(rest);
  return parts;
}

export const HELP_TEXT = `Hive mind war room
@agent-name <task>   send work to one specialist (e.g. @security-auditor audit auth)
/hive <objective>    Queen plans it, assigns workers, reports back
/standup             what got done, what is blocked
/status              database counters
/approvals           pending human approvals
/approve <id>        allow a gated action (deploys, pushes)
/deny <id>           refuse it
/recall <query>      search shared memory
/new                 start a fresh conversation
Anything else continues your conversation with the Queen.`;
