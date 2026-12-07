// What the providers said of the usage limits of the owner's account, by Mesh target, as this runtime heard it: shown
// where the owner decides about a task (devmate mesh status, the workbench's "Waiting for you", the phone page), and
// what keeps a task of a target whose limit is used up from starting (MeshHub.heldUntil). Heard only from what the
// providers say on their own or answer without a model: Codex's account/rateLimits/read and the rolling updates merged
// into it (account/rateLimits/updated), Claude Code's rate_limit_event and the error of a request a limit refused.
// Nothing asks a usage endpoint of theirs with the sign-in. Kept in this runtime's memory alone, never in the Mesh's file: a runtime
// that starts knows nothing until a session of the target says it again.

// How long a limit that was not said to reset at a time is taken as said (one reached holds the target as long): as long
// as the Hub waits for one that refused a turn without saying when (LIMITS.quotaRetryMs).
const UNTIMED_MS = 30 * 60000;
// The names of the limits as a person says them: Claude Code's (rateLimitType), and what Codex says was reached
// (rateLimitReachedType) or is not allowed now (ordinaryUsageAllowed). Codex's windows are named by how long they are.
const NAMES = Object.freeze({ five_hour: '5-hour', seven_day: '7-day', seven_day_opus: '7-day (Opus)', seven_day_sonnet: '7-day (Sonnet)',
  seven_day_overage_included: '7-day (extra usage included)', overage: 'extra usage', rate_limit_reached: 'usage limit',
  workspace_owner_usage_limit_reached: 'usage limit of the workspace', workspace_member_usage_limit_reached: 'your usage limit in the workspace',
  workspace_owner_credits_depleted: 'credits of the workspace', workspace_member_credits_depleted: 'your credits in the workspace', ordinary_usage: 'included usage' });
const STATUS = Object.freeze({ allowed: 'not reached', allowed_warning: 'nearly reached', rejected: 'reached' });
// (Of some, reached is said otherwise.)
const REACHED = Object.freeze({ workspace_owner_credits_depleted: 'used up', workspace_member_credits_depleted: 'used up', ordinary_usage: 'not allowed now' });
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = value => String(value).padStart(2, '0');
const iso = ms => new Date(ms).toISOString();
// A window by how long it is (Codex), or by its name (Claude Code).
const span = minutes => minutes % 1440 === 0 ? minutes / 1440 + '-day' : minutes % 60 === 0 ? minutes / 60 + '-hour' : minutes + '-minute';
export const windowName = window => window.minutes ? span(window.minutes) : NAMES[window.id] || String(window.id).replace(/_/g, ' ');
// A time of this computer's clock as a person reads it beside now: the hour alone on the same day, the day with it
// otherwise.
export function shortTime(ms, now) {
  const at = new Date(ms), clock = two(at.getHours()) + ':' + two(at.getMinutes());
  return at.toDateString() === new Date(now).toDateString() ? clock : DAYS[at.getDay()] + ' ' + at.getDate() + ' ' + MONTHS[at.getMonth()] + ' ' + clock;
}
// Whether a window is reached (and then it keeps requests from going through until it resets, unless something carries
// them on past it): as its status says, where it has one (Claude Code's: how much of it is used can run past the whole
// while requests go through); otherwise used up whole (Codex's).
const spent = window => window.status ? window.status === 'rejected' : window.usedPercent >= 100;

export class UsageReadings {
  // Of each target: the windows heard, by their id, and what carries its turns on past a limit reached as the latest
  // reading said it (goesOn: what it is and when it was said; null where that reading said nothing does).
  constructor(clock = () => Date.now()) { this.clock = clock; this.targets = new Map(); }
  // A reading of the target's provider (codexUsage, claudeUsage). A whole one (a snapshot of Codex's limits) says every
  // window as it is now and takes the place of what was heard. Another (Claude Code) says one limit: where that one lets
  // requests through, or extra usage carries them on, none refuses them now; one that says nothing of either says nothing.
  heard(targetId, reading) {
    const said = reading?.windows || [];
    if (!reading || (!reading.whole && !said.length && !reading.goesOn)) return;
    const at = this.clock(), goesOn = reading.goesOn ? { text: reading.goesOn, at } : null;
    const windows = reading.whole ? new Map() : new Map(this.targets.get(targetId)?.windows || []);
    if (!reading.whole && (goesOn || said.some(window => window.status !== 'rejected'))) for (const [id, window] of windows) if (window.status === 'rejected') windows.delete(id);
    for (const window of said) windows.set(window.id, { ...window, at });
    this.targets.set(targetId, { windows, goesOn });
  }
  // What still holds of it: a window whose reset passed said what is over, and one without a reset is taken as said for
  // half an hour.
  current(targetId) {
    const now = this.clock();
    return [...(this.targets.get(targetId)?.windows.values() || [])].filter(window => window.resetsAt ? window.resetsAt > now : now - window.at < UNTIMED_MS);
  }
  // The windows reached that keep the target's tasks from starting: nothing carries turns on past them.
  holding(targetId) { return this.targets.get(targetId)?.goesOn ? [] : this.current(targetId).filter(spent); }
  // Whether what the provider said of the target's limits still holds (then that, and no earlier word, decides): a
  // window it said, or what carries turns on.
  knows(targetId) { return this.targets.get(targetId)?.goesOn != null || this.current(targetId).length > 0; }
  // Until when a limit the provider said is reached keeps the target's tasks from starting (0: none does): until it
  // resets, or, where that was not said, for half an hour from when it was said.
  usedUpUntil(targetId) {
    const until = this.holding(targetId).map(window => window.resetsAt || window.at + UNTIMED_MS);
    return until.length ? Math.max(...until) : 0;
  }
  // Whether one of those was said without when it resets (then how long it holds is not known: a wait known from before
  // is not cut short by it, MeshHub.heldUntil).
  untimed(targetId) { return this.holding(targetId).some(window => !window.resetsAt); }
  // As it is shown: each window with how much of it is used (Codex) or whether it is reached (Claude Code), what carries
  // turns on past one reached, when it resets and when it was said (asOf), and the same in one line (text). Nothing of
  // the account it belongs to.
  view(targetId) {
    const now = this.clock(), state = this.targets.get(targetId), windows = this.current(targetId), goesOn = state?.goesOn, until = this.usedUpUntil(targetId);
    if (!windows.length && !goesOn) return { windows: [], text: state ? 'Not known: nothing that was heard of it holds now (a session of this target says it again).' : 'Not known: nothing was heard of it since DevMate started (a session of this target says it).' };
    const times = windows.length ? windows.map(window => window.at) : [goesOn.at], once = new Set(times).size === 1;
    const used = window => Math.round(window.usedPercent) + '% used';
    const line = window => windowName(window) + ': ' + (window.status ? ((window.status === 'rejected' && REACHED[window.id]) || STATUS[window.status]) + (window.usedPercent !== undefined ? ', ' + used(window) : '')
      : window.usedPercent === undefined ? 'not said' : window.usedPercent >= 100 ? 'used up' : used(window)) +
      (goesOn && spent(window) ? ' (' + goesOn.text + ')' : '') + (window.resetsAt ? ', resets ' + shortTime(window.resetsAt, now) : '') + (once ? '' : ' (as of ' + shortTime(window.at, now) + ')');
    const lines = windows.length ? windows.map(line) : [goesOn.text[0].toUpperCase() + goesOn.text.slice(1)];
    return { windows: windows.map(window => ({ window: windowName(window), id: window.id, ...(window.usedPercent !== undefined ? { usedPercent: window.usedPercent } : {}), ...(window.status ? { status: window.status } : {}),
      ...(window.minutes ? { minutes: window.minutes } : {}), ...(window.resetsAt ? { resetsAt: iso(window.resetsAt) } : {}), asOf: iso(window.at) })),
    ...(goesOn ? { goesOn: goesOn.text } : {}), ...(until ? { usedUpUntil: iso(until) } : {}),
    text: lines.join('; ') + (once ? ' (as of ' + shortTime(times[0], now) + ')' : '') +
      (!until ? '' : this.untimed(targetId) ? '. A task allowed now waits at least until ' + shortTime(until, now) + ': when it resets was not said.' : '. A task allowed now waits until ' + shortTime(until, now) + '.') };
  }
}
