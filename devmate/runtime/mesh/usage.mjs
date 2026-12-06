// What the providers said of the usage limits of the owner's account, by Mesh target, as this runtime heard it: shown
// where the owner decides about a task (devmate mesh status, the workbench's "Waiting for you", the phone page), and
// what keeps a task of a target whose limit is used up from starting (MeshHub.heldUntil). Heard only from what the
// providers say on their own or answer without a model: Codex's account/rateLimits notifications and its
// account/rateLimits/read, Claude Code's rate_limit_event and the error of a request a limit refused. Nothing asks a
// usage endpoint of theirs with the sign-in. Kept in this runtime's memory alone, never in the Mesh's file: a runtime
// that starts knows nothing until a session of the target says it again.

// How long a limit that was not said to reset at a time is taken as said: as long as the Hub waits for one that refused
// a turn without saying when (LIMITS.quotaRetryMs).
const UNTIMED_MS = 30 * 60000;
// Claude Code's names of its limits, as a person says them.
const NAMES = Object.freeze({ five_hour: '5-hour', seven_day: '7-day', seven_day_opus: '7-day (Opus)', seven_day_sonnet: '7-day (Sonnet)', overage: 'extra usage' });
const STATUS = Object.freeze({ allowed: 'not reached', allowed_warning: 'nearly reached', rejected: 'reached' });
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
// Whether a window keeps requests from going through until it resets.
const spent = window => window.usedPercent >= 100 || window.status === 'rejected';

export class UsageReadings {
  // Of each target: the windows heard, by their id, and when the latest reading said there is none (none: null where it
  // did not).
  constructor(clock = () => Date.now()) { this.clock = clock; this.targets = new Map(); }
  // A reading of the target's provider (codexUsage, claudeUsage). A whole one (Codex) says every window as it is now and
  // takes the place of what was heard, one without any window too: no limit holds then. Another (Claude Code) says one
  // limit, and where that one lets requests through, none refuses them now; one that says no limit says nothing.
  heard(targetId, reading) {
    const said = reading?.windows || [];
    if (!said.length && !reading?.whole) return;
    const at = this.clock(), windows = reading.whole ? new Map() : new Map(this.targets.get(targetId)?.windows || []);
    if (!reading.whole && said.some(window => window.status !== 'rejected')) for (const [id, window] of windows) if (window.status === 'rejected') windows.delete(id);
    for (const window of said) windows.set(window.id, { ...window, at });
    this.targets.set(targetId, { windows, none: said.length ? null : at });
  }
  // What still holds of it: a window whose reset passed said what is over, and one without a reset is taken as said for
  // half an hour.
  current(targetId) {
    const now = this.clock();
    return [...(this.targets.get(targetId)?.windows.values() || [])].filter(window => window.resetsAt ? window.resetsAt > now : now - window.at < UNTIMED_MS);
  }
  // Whether what the provider said of the target's limits still holds (then that, and no earlier word, decides): a
  // window it said, or that it said there is none.
  knows(targetId) { return this.targets.get(targetId)?.none != null || this.current(targetId).length > 0; }
  // Until when a limit the provider said is used up keeps the target's tasks from starting (0: none said so).
  usedUpUntil(targetId) {
    const until = this.current(targetId).filter(window => spent(window) && window.resetsAt).map(window => window.resetsAt);
    return until.length ? Math.max(...until) : 0;
  }
  // As it is shown: each window with how much of it is used (Codex) or whether it is reached (Claude Code), when it
  // resets and when it was said (asOf), and the same in one line (text). Nothing of the account it belongs to.
  view(targetId) {
    const now = this.clock(), windows = this.current(targetId), until = this.usedUpUntil(targetId), none = this.targets.get(targetId)?.none;
    if (none != null) return { windows: [], text: 'None: the provider said no limit holds now (as of ' + shortTime(none, now) + ').' };
    if (!windows.length) return { windows: [], text: 'Not known: nothing was heard of it since DevMate started (a session of this target says it).' };
    const once = new Set(windows.map(window => window.at)).size === 1;
    const line = window => windowName(window) + ': ' + (window.usedPercent !== undefined ? (window.usedPercent >= 100 ? 'used up' : Math.round(window.usedPercent) + '% used') : STATUS[window.status]) +
      (window.resetsAt ? ', resets ' + shortTime(window.resetsAt, now) : '') + (once ? '' : ' (as of ' + shortTime(window.at, now) + ')');
    return { windows: windows.map(window => ({ window: windowName(window), id: window.id, ...(window.usedPercent !== undefined ? { usedPercent: window.usedPercent } : {}), ...(window.status ? { status: window.status } : {}),
      ...(window.minutes ? { minutes: window.minutes } : {}), ...(window.resetsAt ? { resetsAt: iso(window.resetsAt) } : {}), asOf: iso(window.at) })),
    ...(until ? { usedUpUntil: iso(until) } : {}),
    text: windows.map(line).join('; ') + (once ? ' (as of ' + shortTime(windows[0].at, now) + ')' : '') + (until ? '. A task allowed now waits until ' + shortTime(until, now) + '.' : '') };
  }
}
