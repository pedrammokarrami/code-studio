/* ONE ROOM — what each person is doing, read from the mission itself.
 *
 * Nothing here invents an activity: every state is a pure function of the
 * world the server sends (the mission's status and phase, the department's
 * state and counts, the actor's state, task status and duty, and the pending
 * approvals). When the state says there is no work, the person waits; when
 * the connection is down, the room says offline instead.
 *
 * No three.js import: the module is pure JavaScript, so `node:test` checks
 * every rule without installing anything.
 */

export const ACTIVITIES = [
  'research',
  'coding',
  'planning',
  'meeting',
  'discussion',
  'analysis',
  'presentation',
  'testing',
  'waiting',
  'completed',
  'error',
  'offline',
  'unknown',
];

export const ACTIVITY_WORDS = {
  en: {
    research: 'Research',
    coding: 'Coding',
    planning: 'Planning',
    meeting: 'Meeting',
    discussion: 'Discussion',
    analysis: 'Analysis',
    presentation: 'Presentation',
    testing: 'Testing',
    waiting: 'Waiting',
    completed: 'Completed',
    error: 'Needs attention',
    offline: 'Offline',
    unknown: 'Unknown',
  },
  fa: {
    research: 'تحقیق',
    coding: 'کدنویسی',
    planning: 'برنامه‌ریزی',
    meeting: 'جلسه',
    discussion: 'گفت‌وگو',
    analysis: 'تحلیل',
    presentation: 'ارائه',
    testing: 'آزمون',
    waiting: 'در انتظار',
    completed: 'تکمیل‌شده',
    error: 'نیازمند توجه',
    offline: 'آفلاین',
    unknown: 'نامشخص',
  },
};

const RESEARCH = /research|market|survey|competitor|discovery|interview|اكتشاف|تحقیق|بازار|رقبا|مصاحبه|نظرسنجی/i;
const ANALYSIS = /analytic|metric|dashboard|data|finance|invoice|pricing|audit|score|گزارش|داده|مالی|قیمت|حسابرسی|امتیاز/i;
const TESTING = /test|qa|verify|validat|check|آزمون|تست|بررسی|تأیید/i;
const PRESENTATION = /present|deck|landing|page|design|logo|brand|marketing|growth|campaign|social|creative|video|storyboard|ارائه|طراحی|برنامه|کمپین|ویدئو|برند/i;
const PLANNING = /plan|spec|roadmap|product|architect|requirement|journey|scope|strategy|برنامه|مشخصات|محصول|معماری|استراتژی|دامنه/i;

const STOPPED_TASK = new Set(['FAILED', 'BLOCKED', 'CANCELLED', 'RETRYING']);
const PLANNING_TASK = new Set(['PLANNED', 'READY', 'QUEUED', 'PLANNING', 'PLAN']);

/** A person waiting on the founder, and how many are waiting with them. */
export function waitingActors(world) {
  return (world?.actors || []).filter((actor) => actor.state === 'waiting' || Boolean(actor.approvalId));
}

function textOf(actor) {
  return `${actor?.role || ''} ${actor?.duty || ''}`;
}

/**
 * The real activity of one actor in the world the server sent.
 *
 * `connected` is false when the journal socket is down: the last world may be
 * stale, so the person is shown offline rather than pretending to work.
 */
export function activityOf(actor, world, { connected = true } = {}) {
  if (!world) return 'unknown';
  if (connected === false) return 'offline';
  const mission = world.mission || {};
  const room = (world.rooms || []).find((item) => item.id === actor?.dept) || null;
  const taskStatus = String(actor?.taskStatus || '').toUpperCase();
  const text = textOf(actor);

  if (mission.status === 'COMPLETED') return 'completed';
  if (['FAILED', 'BLOCKED', 'CANCELLED'].includes(mission.status)) return 'error';
  if (actor?.state === 'blocked' || STOPPED_TASK.has(taskStatus)) return 'error';

  if (actor?.state === 'waiting' || actor?.approvalId) {
    return waitingActors(world).length >= 2 ? 'meeting' : 'discussion';
  }

  if (actor?.role === 'chief') {
    if (!room) return 'waiting';
    if (room.state === 'blocked') return 'error';
    if (room.state === 'active') {
      return (room.counts?.running || 0) >= 2 ? 'meeting' : 'planning';
    }
    if (room.state === 'idle') {
      return (room.counts?.completed || 0) > 0 ? 'completed' : 'waiting';
    }
    return 'waiting';
  }

  // An employee: the task's own status first, then what its duty is about.
  if (taskStatus === 'COMPLETED') return 'completed';
  if (taskStatus === 'RESEARCHING') return 'research';
  if (taskStatus === 'VALIDATING') return 'testing';
  if (PLANNING_TASK.has(taskStatus)) return 'planning';
  if (taskStatus === 'RUNNING' || actor?.state === 'working') {
    if (RESEARCH.test(text)) return 'research';
    if (TESTING.test(text)) return 'testing';
    if (ANALYSIS.test(text)) return 'analysis';
    if (PRESENTATION.test(text)) return 'presentation';
    if (PLANNING.test(text)) return 'planning';
    return 'coding';
  }
  if (actor?.state === 'idle') return 'waiting';
  return 'waiting';
}

/** The founder at the executive desk, in the mission's real state. */
export function founderActivityOf(world, { connected = true } = {}) {
  if (!world) return 'unknown';
  if (connected === false) return 'offline';
  const mission = world.mission || {};
  if (mission.status === 'COMPLETED') return 'completed';
  if (['FAILED', 'BLOCKED', 'CANCELLED'].includes(mission.status)) return 'error';
  const waiting = waitingActors(world).length;
  if (waiting > 0) return waiting >= 2 ? 'meeting' : 'discussion';
  if (['PLANNING', 'CLARIFYING', 'VENTURING'].includes(mission.status) || mission.phase === 'plan') return 'planning';
  if (['RESEARCHING'].includes(mission.status) || mission.phase === 'research') return 'research';
  if (['EXECUTING', 'INTEGRATING', 'VERIFYING'].includes(mission.status) || mission.running) return 'coding';
  if (mission.status === 'PAUSED') return 'waiting';
  return 'waiting';
}

/**
 * Which mocap clip of the AAA pack carries an activity. A walk always wins
 * while the person is moving; sitting at a desk is the `sit` clip and the
 * discussion, meeting and presentation are the standing `talk` gestures.
 */
export function clipFor(activity, { moving = false, seated = false } = {}) {
  if (moving) return 'walk';
  switch (activity) {
    case 'coding':
    case 'analysis':
    case 'testing':
    case 'research':
    case 'planning':
      return seated ? 'sit' : 'talk';
    case 'presentation':
    case 'meeting':
    case 'discussion':
      return seated ? 'sit' : 'talk';
    case 'completed':
      return seated ? 'sit' : 'wave';
    case 'error':
      return seated ? 'sit' : 'idle_look';
    case 'waiting':
      return seated ? 'sit' : 'idle_look';
    case 'offline':
    case 'unknown':
      return seated ? 'sit' : 'idle';
    default:
      return 'idle';
  }
}

/** Which mocap clip the seated founder plays in the mission's real state. */
export function founderClipFor(activity) {
  return activity === 'completed' ? 'wave' : 'sit';
}

/** The finger layer the AAA pack plays for an activity. */
export function fingerFor(activity) {
  if (activity === 'coding') return 'typing';
  if (activity === 'presentation') return 'point';
  if (activity === 'error') return 'curl';
  return 'relaxed';
}

/** The floor ring colour for a state the founder must see, or null. */
export function ringFor(activity) {
  if (activity === 'meeting' || activity === 'discussion' || activity === 'waiting') return 0xf5a524;
  if (activity === 'error') return 0xe5484d;
  if (activity === 'completed') return 0x35c28f;
  return null;
}

export function activityWord(activity, lang = 'en') {
  return (ACTIVITY_WORDS[lang] || ACTIVITY_WORDS.en)[activity] || activity || '';
}

/** The department's screen: what its team is really doing right now. */
export function roomActivity(world, room, { connected = true } = {}) {
  if (!world || connected === false) return connected === false ? 'offline' : 'unknown';
  const team = (world.actors || []).filter((actor) => actor.dept === room?.id);
  const chief = team.find((actor) => actor.role === 'chief');
  const employee = team.find((actor) => actor.role !== 'chief');
  if (chief) return activityOf(chief, world, { connected });
  if (employee) return activityOf(employee, world, { connected });
  if (room?.state === 'locked') return 'waiting';
  if (world.mission?.status === 'COMPLETED') return 'completed';
  if (['FAILED', 'BLOCKED'].includes(world.mission?.status)) return 'error';
  if (room?.state === 'blocked') return 'error';
  if ((room?.counts?.completed || 0) > 0) return 'completed';
  if ((room?.counts?.running || 0) > 0) return 'coding';
  return world.mission?.running ? 'planning' : 'waiting';
}
