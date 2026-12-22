import { progress } from './graph.js';

/**
 * ONE ROOM — the HQ and the world it projects.
 *
 * The world holds no state of its own: every room, employee, delivery and file in
 * it is derived from the mission snapshot that the factory already persists from
 * its event log. `buildWorld(mission)` is a pure function, so the same mission
 * always draws the same HQ, and nothing moves in it without a task, an artifact or
 * an approval behind the movement.
 */

const ROOM_WIDTH = 5.6;
const ROOM_DEPTH = 5.2;
const ROW_PITCH = 6.2;
const ROW_Z = 5;
const CORRIDOR_HALF = 2.4;
const HALL_HALF = 21.8;
const NORTH_SLOTS = 7;

/**
 * The thirteen departments of the HQ. `north` rooms line the far side of the
 * hall and the rest line the near side; a room is unlocked by the work its
 * department really produced in this mission.
 */
export const DEPARTMENTS = [
  {
    id: 'strategy',
    name: 'تالار استراتژی',
    nameEn: 'CEO & Strategy',
    glyph: 'compass',
    color: '#e8c66b',
    duty: 'هدف را روشن می‌کند، تصمیم‌ها و بودجه را می‌بندد',
    dutyEn: 'Holds the goal, the decisions and the budget',
  },
  {
    id: 'research',
    name: 'تحقیق و بازار',
    nameEn: 'Research & Market',
    glyph: 'search',
    color: '#5bc8c0',
    duty: 'بازار و رقبا را با منبع روشن می‌کند',
    dutyEn: 'Reads the market and the competitors with sources',
  },
  {
    id: 'product',
    name: 'محصول',
    nameEn: 'Product & R&D',
    glyph: 'blueprint',
    color: '#8fb8f5',
    duty: 'مشخصات، سفر کاربر و دامنهٔ محصول را می‌نویسد',
    dutyEn: 'Writes the specification, journeys and scope',
  },
  {
    id: 'engineering',
    name: 'مهندسی',
    nameEn: 'Software Engineering',
    glyph: 'code',
    color: '#7da7d9',
    duty: 'کد را می‌سازد و با تست واقعی تحویل می‌دهد',
    dutyEn: 'Builds the code and proves it with real tests',
  },
  {
    id: 'design',
    name: 'طراحی',
    nameEn: 'UI/UX & Design',
    glyph: 'pen',
    color: '#c79bf2',
    duty: 'رابط، سیستم طراحی و دسترس‌پذیری را می‌سازد',
    dutyEn: 'Owns the interface, the design system and accessibility',
  },
  {
    id: 'marketing',
    name: 'بازاریابی و رشد',
    nameEn: 'Marketing & Growth',
    glyph: 'megaphone',
    color: '#f2994a',
    duty: 'پیام، صفحهٔ فرود و کمپین را می‌سازد',
    dutyEn: 'Owns the message, the landing page and the campaigns',
  },
  {
    id: 'sales',
    name: 'فروش',
    nameEn: 'Sales & BD',
    glyph: 'tag',
    color: '#f2c14e',
    duty: 'سرنخ، پیشنهاد قیمت و قیف فروش را می‌سازد',
    dutyEn: 'Owns the leads, the quotes and the pipeline',
  },
  {
    id: 'finance',
    name: 'مالی',
    nameEn: 'Finance & Accounting',
    glyph: 'coin',
    color: '#9bd37a',
    duty: 'مدل مالی، قیمت و هزینهٔ واحد را می‌سازد',
    dutyEn: 'Owns the financial model, pricing and unit economics',
  },
  {
    id: 'legal',
    name: 'حقوقی',
    nameEn: 'Legal & Compliance',
    glyph: 'shield',
    color: '#a0aec0',
    duty: 'شرایط، حریم خصوصی و مجوزها را پیش‌نویس می‌کند',
    dutyEn: 'Drafts the terms, the privacy policy and the licences',
  },
  {
    id: 'support',
    name: 'پشتیبانی',
    nameEn: 'Customer Support',
    glyph: 'chat',
    color: '#71c7ec',
    duty: 'راهنما، پاسخ‌ها و مسیر تیکت را می‌سازد',
    dutyEn: 'Owns the help centre, the answers and the triage',
  },
  {
    id: 'operations',
    name: 'عملیات',
    nameEn: 'Operations & PM',
    glyph: 'list',
    color: '#b6c2cf',
    duty: 'زمان‌بندی، تحویل و ریسک را نگه می‌دارد',
    dutyEn: 'Keeps the schedule, the delivery and the risks',
  },
  {
    id: 'creative',
    name: 'استودیو',
    nameEn: 'Creative Studio',
    glyph: 'spark',
    color: '#f08bb4',
    duty: 'تصویر، ویدئو، لوگو و ارائه را می‌سازد',
    dutyEn: 'Produces images, video, logos and presentations',
  },
  {
    id: 'data',
    name: 'داده',
    nameEn: 'Data & Analytics',
    glyph: 'bars',
    color: '#6ee7b7',
    duty: 'طرح رویداد، شاخص و داشبورد را می‌سازد',
    dutyEn: 'Owns the event schema, the metrics and the dashboards',
  },
];

const MODULE_DEPARTMENT = new Map([
  ['platform', 'engineering'],
  ['architecture', 'engineering'],
  ['core', 'engineering'],
  ['records', 'engineering'],
  ['database', 'engineering'],
  ['accounts', 'engineering'],
  ['access', 'engineering'],
  ['security', 'engineering'],
  ['projects', 'operations'],
  ['tasks', 'operations'],
  ['delivery', 'operations'],
  ['admin', 'operations'],
  ['notifications', 'support'],
  ['frontend', 'design'],
  ['ui', 'design'],
  ['site', 'marketing'],
  ['page', 'marketing'],
]);

/** The words a task uses decide its department before its module name does. */
const KEYWORD_DEPARTMENT = [
  [/payment|invoice|pricing|budget|revenue|financ|billing|margin|unit econom/i, 'finance'],
  [/legal|terms of|privacy|licen[cs]e|contract|policy|gdpr|consent|cookie/i, 'legal'],
  [/support|help centre|help center|faq|ticket|triage|inbox/i, 'support'],
  [/campaign|seo|social|growth|landing|marketing|newsletter|audience|acquisition/i, 'marketing'],
  [/sales|crm|lead|quote|pipeline|outreach|partnership|pitch/i, 'sales'],
  [/analytic|metric|chart|dashboard|funnel|cohort|event schema|instrumentation/i, 'data'],
  [/logo|brand|image|video|deck|presentation|palette|poster|storyboard|creative/i, 'creative'],
  [/wireframe|design system|typography|contrast|accessib|layout|theme|stylesheet/i, 'design'],
  [/specification|requirement|persona|journey|roadmap|feature|scope/i, 'product'],
  [/research|competitor|market study|market map|survey|sizing/i, 'research'],
  [/docker|deploy|container|pipeline|readme|delivery|schedule|runbook|devops/i, 'operations'],
  [/strategy|positioning|business plan|decision|go-to-market/i, 'strategy'],
];

let cachedLayout = null;

/** The HQ floor plan: thirteen rooms on two sides of one hall. */
export function hqLayout() {
  if (cachedLayout) return cachedLayout;
  const rooms = DEPARTMENTS.map((department, index) => {
    const north = index < NORTH_SLOTS;
    const slot = north ? index : index - NORTH_SLOTS;
    const x = north ? -18.6 + slot * ROW_PITCH : -15.5 + slot * ROW_PITCH;
    const z = north ? -ROW_Z : ROW_Z;
    // The back wall is away from the hall; the door opens onto it.
    const back = north ? -1 : 1;
    const doorZ = z - back * (ROOM_DEPTH / 2);
    const desks = [-1.75, 0, 1.75].map((offset) => [Number((x + offset).toFixed(3)), 0, Number((z - back * 0.6).toFixed(3))]);
    return {
      id: department.id,
      name: department.name,
      nameEn: department.nameEn,
      glyph: department.glyph,
      color: department.color,
      duty: department.duty,
      dutyEn: department.dutyEn,
      x: Number(x.toFixed(3)),
      z,
      w: ROOM_WIDTH,
      d: ROOM_DEPTH,
      side: north ? 'north' : 'south',
      door: [x, 0, Number(doorZ.toFixed(3))],
      desks,
      head: [x, 0, Number((z + back * 1.5).toFixed(3))],
    };
  });
  cachedLayout = {
    rooms,
    corridor: { x0: -HALL_HALF, x1: HALL_HALF, z0: -CORRIDOR_HALF, z1: CORRIDOR_HALF },
    founder: { x: 0, z: 0 },
    review: { x: 16.5, z: 0 },
    bounds: { x0: -22.4, x1: 22.4, z0: -8.6, z1: 8.6 },
  };
  return cachedLayout;
}

/** The department a task belongs to, read from what the task really writes. */
export function departmentOfTask(task) {
  const haystack = [task?.title || '', task?.objective || '', (task?.files || []).join(' '), (task?.tests || []).join(' ')].join(' ');
  for (const [pattern, department] of KEYWORD_DEPARTMENT) {
    if (pattern.test(haystack)) return department;
  }
  const byModule = MODULE_DEPARTMENT.get(task?.moduleId);
  if (byModule) return byModule;
  return 'engineering';
}

const ACTIVE_STATUS = new Set(['RUNNING', 'VALIDATING', 'QUEUED', 'RETRYING', 'RESEARCHING']);
const STOPPED_STATUS = new Set(['FAILED', 'BLOCKED']);
const PAUSED_STATUS = new Set(['PAUSED', 'BLOCKED', 'FAILED', 'CANCELLED']);

/** The department a phase of the mission really works in. */
const PHASE_DEPARTMENT = new Map([
  ['venture', 'strategy'],
  ['advice', 'strategy'],
  ['clarify', 'strategy'],
  ['proposals', 'strategy'],
  ['plan', 'product'],
  ['research', 'research'],
  ['build', 'engineering'],
  ['integrate', 'operations'],
  ['verify', 'operations'],
  ['report', 'strategy'],
]);

const STAGE_BY_PHASE = new Map([
  ['intake', 'IDEA'],
  ['advice', 'IDEA'],
  ['venture', 'RESEARCH'],
  ['clarify', 'INTERVIEW'],
  ['proposals', 'PLAN'],
  ['plan', 'PLAN'],
  ['research', 'RESEARCH'],
  ['build', 'BUILD'],
  ['integrate', 'VERIFY'],
  ['verify', 'VERIFY'],
  ['audit', 'REVIEW'],
  ['report', 'LAUNCH'],
  ['done', 'LAUNCH'],
]);

const STAGE_BY_STATUS = new Map([
  ['VENTURING', 'RESEARCH'],
  ['CLARIFYING', 'INTERVIEW'],
  ['PLANNING', 'PLAN'],
  ['RESEARCHING', 'RESEARCH'],
  ['EXECUTING', 'BUILD'],
  ['INTEGRATING', 'VERIFY'],
  ['VERIFYING', 'VERIFY'],
  ['COMPLETED', 'LAUNCH'],
  ['ANSWERED', 'IDEA'],
  ['PAUSED', 'PAUSED'],
  ['BLOCKED', 'PAUSED'],
  ['FAILED', 'PAUSED'],
  ['CANCELLED', 'PAUSED'],
]);

function kindOf(filePath) {
  const lower = String(filePath || '').toLowerCase();
  if (lower.endsWith('.svg')) return 'image';
  if (/\.(png|jpe?g|webp|gif)$/.test(lower)) return 'image';
  if (/\.(mp4|webm|mov)$/.test(lower)) return 'video';
  if (lower.endsWith('.md')) return 'doc';
  if (lower.endsWith('.json')) return 'json';
  if (/\.(js|mjs|ts|css|html|py|sh|yml|yaml)$/.test(lower)) return 'code';
  return 'text';
}

function clip(value, limit = 400) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

function fileName(file) {
  return typeof file === 'string' ? file : file?.path || '';
}

/** What the mission waits on: the approvals and questions the founder answers. */
export function pendingApprovals(mission, { fa = false } = {}) {
  const out = [];
  // A closed mission has nothing left to approve: a stale question or preview
  // card from an earlier state is never shown once the mission is COMPLETED.
  if (['COMPLETED', 'CANCELLED', 'ANSWERED'].includes(mission.status)) return out;
  // A stopped mission shows only the way to try again; a paused one still
  // keeps the question it was really waiting on when it stopped.
  const stopped = ['BLOCKED', 'FAILED'].includes(mission.status);
  const ventureApproval = mission.venture?.approval;
  if (!stopped && ventureApproval?.required && ventureApproval.decision == null) {
    out.push({
      id: 'approval',
      level: 2,
      kind: 'approval',
      blocking: true,
      dept: 'strategy',
      question: ventureApproval.question || (fa ? 'چطور ادامه بدهم؟' : 'How should I continue?'),
      detail: clip(ventureApproval.proposal || '', 260),
      options: [ventureApproval.acceptLabel, ventureApproval.keepLabel].filter(Boolean),
    });
  }
  const current = mission.interview?.current;
  if (!stopped && current?.text) {
    out.push({
      id: `interview:${current.id || 'question'}`,
      level: 2,
      kind: 'question',
      blocking: true,
      dept: 'strategy',
      question: current.text,
      detail: '',
      options: Array.isArray(current.options) ? current.options : [],
    });
  }
  if (!stopped && mission.status === 'CLARIFYING' && Array.isArray(mission.clarify?.questions)) {
    for (const question of mission.clarify.questions.slice(0, 3)) {
      out.push({
        id: `clarify:${question.id}`,
        level: 2,
        kind: 'question',
        blocking: true,
        dept: 'strategy',
        question: question.text,
        detail: '',
        options: Array.isArray(question.options) ? question.options : [],
      });
    }
  }
  if (['PAUSED', 'BLOCKED', 'FAILED'].includes(mission.status)) {
    out.push({
      id: 'resume',
      level: 2,
      kind: 'resume',
      blocking: true,
      dept: 'operations',
      question:
        mission.status === 'PAUSED'
          ? fa
            ? 'مأموریت متوقف است. ادامه بدهم؟'
            : 'The mission is paused. Continue?'
          : fa
            ? 'مأموریت متوقف شد. دوباره تلاش کنم؟'
            : 'The mission stopped. Try again?',
      detail: clip(mission.error || '', 260),
      options: [],
    });
  }
  return out;
}

/** The whole world, derived from the mission: no state of its own. */
export function buildWorld(mission) {
  if (!mission) return null;
  const layout = hqLayout();
  const fa = /[\u0600-\u06FF]/.test(String(mission.prompt || ''));
  const tasks = Object.values(mission.tasks || {});
  const runs = Array.isArray(mission.agentRuns) ? mission.agentRuns : [];

  const deptOfTask = new Map();
  const tasksByDept = new Map(DEPARTMENTS.map((department) => [department.id, []]));
  for (const task of tasks) {
    const department = departmentOfTask(task);
    deptOfTask.set(task.id, department);
    tasksByDept.get(department)?.push(task);
  }

  const costByTask = new Map();
  let tokens = 0;
  let usd = 0;
  let pricedRuns = 0;
  const models = new Set();
  for (const run of runs) {
    if (!run) continue;
    if (Number.isFinite(run.tokens)) tokens += run.tokens;
    if (Number.isFinite(run.cost)) {
      usd += run.cost;
      pricedRuns += 1;
    }
    if (run.model) models.add(run.model);
    if (run.taskId && Number.isFinite(run.cost)) {
      costByTask.set(run.taskId, (costByTask.get(run.taskId) || 0) + run.cost);
    }
  }

  // The files the mission really wrote: the evidence of every task.
  const artifacts = [];
  // What the department produced as mission data — the venture analysis, the
  // pathway choice, the specification, the technical proof, the auditor's
  // scorecards — is a real output too, and it opens in the room the same way.
  const record = (id, kind, dept, label, labelEn, path = id) => ({
    id,
    path,
    label: fa ? label : labelEn,
    kind,
    dept,
    taskId: null,
    state: 'ready',
    virtual: true,
  });
  if (mission.venture) artifacts.push(record('venture', 'venture', 'strategy', 'تحلیل ایده و بازار', 'Idea and market analysis'));
  if (mission.pathways) artifacts.push(record('pathways', 'pathways', 'strategy', 'سه مسیر محصول و رأی داور', 'Pathways and the judge'));
  if (mission.spec) artifacts.push(record('spec', 'spec', 'product', 'مشخصات محصول', 'Product specification'));
  if (mission.audit) artifacts.push(record('audit', 'audit', 'strategy', 'کارت امتیاز حسابرس', 'Auditor scorecards'));
  if (mission.probes?.ran) artifacts.push(record('probes', 'probes', 'engineering', 'اثبات فنی', 'Technical proof'));
  if (mission.research?.findings?.length || mission.research?.resources?.length) {
    artifacts.push(record('research', 'research', 'research', 'یافته‌های تحقیق', 'Research findings'));
  }
  if (mission.verification) artifacts.push(record('verification', 'verification', 'operations', 'بررسی‌های تأیید', 'Verification checks'));
  if (mission.report) artifacts.push(record('report', 'report', 'strategy', 'گزارش مأموریت', 'Mission report', 'report.md'));
  for (const task of tasks) {
    for (const file of task.evidence?.files || []) {
      const filePath = fileName(file);
      if (!filePath) continue;
      artifacts.push({
        id: `${task.id}:${filePath}`,
        path: filePath,
        label: filePath.split('/').pop(),
        kind: kindOf(filePath),
        dept: deptOfTask.get(task.id) || 'engineering',
        taskId: task.id,
        state: task.status === 'COMPLETED' ? 'ready' : 'draft',
      });
    }
  }
  const artifactsByDept = new Map();
  for (const artifact of artifacts) {
    artifactsByDept.set(artifact.dept, (artifactsByDept.get(artifact.dept) || 0) + 1);
  }

  // What has no department of its own still belongs to one: the checks and the
  // integrations are the operations department's work.
  const signals = new Map();
  const mark = (department, amount = 1) => signals.set(department, (signals.get(department) || 0) + amount);
  if (mission.checks?.length) mark('operations');
  if (mission.integrations?.length) mark('operations');

  // Before anything is written, the one department really at work is the one the
  // mission is in. It is shown working and claims no output it does not have.
  const missionRunning = ['VENTURING', 'CLARIFYING', 'PLANNING', 'RESEARCHING', 'EXECUTING', 'INTEGRATING', 'VERIFYING'].includes(
    mission.status,
  );
  const phaseDepartment =
    missionRunning && artifacts.length === 0 && tasks.length === 0 ? PHASE_DEPARTMENT.get(mission.phase) || null : null;

  const approvals = pendingApprovals(mission, { fa });
  const waitingDepts = new Set(approvals.filter((item) => item.blocking).map((item) => item.dept));
  const approvalByApproval = new Map();
  for (const approval of approvals) {
    if (approval.blocking && !approvalByApproval.has(approval.dept)) approvalByApproval.set(approval.dept, approval.id);
  }

  const rooms = [];
  const actors = [];
  const deliveries = [];

  for (const room of layout.rooms) {
    const deptTasks = tasksByDept.get(room.id) || [];
    const running = deptTasks.filter((task) => ACTIVE_STATUS.has(task.status)).length;
    const completed = deptTasks.filter((task) => task.status === 'COMPLETED').length;
    const stopped = deptTasks.filter((task) => STOPPED_STATUS.has(task.status)).length;
    const outputs = (artifactsByDept.get(room.id) || 0) + (signals.get(room.id) || 0);
    const waiting = waitingDepts.has(room.id);
    const workingNow = phaseDepartment === room.id;

    let state = 'locked';
    if (waiting) state = 'waiting';
    else if (running || workingNow) state = 'active';
    else if (outputs > 0 || completed > 0) state = 'idle';
    else if (stopped) state = 'blocked';

    rooms.push({
      ...room,
      state,
      counts: { tasks: deptTasks.length, running, completed, stopped, outputs },
      artifacts: (artifactsByDept.get(room.id) || 0),
      approvalId: approvalByApproval.get(room.id) || null,
    });

    if (state === 'locked') continue;

    // The department head: present because the room itself has real work behind it.
    // When the moment waits on the founder, the head leaves for the founder's desk.
    actors.push({
      id: `chief_${room.id}`,
      dept: room.id,
      role: 'chief',
      name: fa ? `مدیر ${room.name}` : `${room.nameEn} lead`,
      duty: fa ? room.duty : room.dutyEn,
      state: state === 'waiting' ? 'waiting' : state === 'active' ? 'working' : state === 'blocked' ? 'blocked' : 'idle',
      at: state === 'waiting' ? [layout.founder.x + 1.5, 0, layout.founder.z + 1.7] : room.head,
      taskId: null,
      approvalId: approvalByApproval.get(room.id) || null,
      cost: 0,
    });

    // The employees at work: one per task the mission is really running.
    const ordered = [...deptTasks].sort(compareTasks);
    ordered.slice(0, room.desks.length).forEach((task, index) => {
      const active = ACTIVE_STATUS.has(task.status);
      const stoppedTask = STOPPED_STATUS.has(task.status);
      actors.push({
        id: `emp_${task.id}`,
        dept: room.id,
        role: task.role || task.agentRole || 'worker',
        name: task.roleName || task.role || task.agentRole || (fa ? 'کارمند' : 'employee'),
        duty: task.title || task.id,
        state: active ? 'working' : stoppedTask ? 'blocked' : 'idle',
        at: room.desks[index],
        taskId: task.id,
        taskStatus: task.status,
        approvalId: null,
        cost: costByTask.get(task.id) || 0,
      });
    });
  }

  // A dependency that is already done and a task that is not: a real delivery.
  for (const task of tasks) {
    if (['COMPLETED', 'CANCELLED', 'BLOCKED'].includes(task.status)) continue;
    for (const depId of task.deps || []) {
      const dep = mission.tasks?.[depId];
      if (!dep || dep.status !== 'COMPLETED') continue;
      const from = deptOfTask.get(depId);
      const to = deptOfTask.get(task.id);
      if (!from || !to || from === to) continue;
      deliveries.push({
        id: `${depId}->${task.id}`,
        from,
        to,
        artifact: fileName((dep.evidence?.files || [])[0]) || null,
        carrier: dep.roleName || dep.role || 'agent',
      });
    }
  }

  const waitingOnFounder = approvals.some((item) => item.blocking);
  let stage = PAUSED_STATUS.has(mission.status)
    ? 'PAUSED'
    : STAGE_BY_PHASE.get(mission.phase) || STAGE_BY_STATUS.get(mission.status) || 'IDEA';
  // The factory keeps the clarify phase until it plans; the world says what the
  // mission is really doing: an interview only while a question waits for one.
  if (stage === 'INTERVIEW' && !waitingOnFounder) stage = 'PLAN';
  const progressValue = progress(mission);
  const feed = (mission.chat || []).slice(-24).map((message) => ({
    id: message.id,
    role: message.role,
    text: clip(message.text, 500),
    at: message.at,
  }));

  return {
    mission: {
      id: mission.id,
      title: mission.title,
      prompt: clip(mission.prompt, 400),
      status: mission.status,
      phase: mission.phase,
      stage,
      running: ['PLANNING', 'RESEARCHING', 'EXECUTING', 'INTEGRATING', 'VERIFYING', 'VENTURING', 'CLARIFYING'].includes(mission.status),
      createdAt: mission.createdAt,
      updatedAt: mission.updatedAt,
      error: clip(mission.error || '', 300),
    },
    lang: fa ? 'fa' : 'en',
    progress: progressValue,
    stage,
    rooms,
    actors,
    deliveries,
    approvals,
    artifacts: artifacts.slice(0, 120),
    cost: {
      tokens,
      usd: pricedRuns ? Number(usd.toFixed(4)) : null,
      runs: runs.length,
      models: [...models].slice(0, 6),
    },
    feed,
    layout: {
      corridor: layout.corridor,
      founder: layout.founder,
      review: layout.review,
      bounds: layout.bounds,
    },
  };
}

/** Running work first, then stopped work, then everything else, newest first. */
function compareTasks(one, other) {
  const weight = (task) => (ACTIVE_STATUS.has(task.status) ? 0 : STOPPED_STATUS.has(task.status) ? 1 : 2);
  return (
    weight(one) - weight(other) ||
    String(other.updatedAt || other.at || '').localeCompare(String(one.updatedAt || one.at || '')) ||
    String(one.id).localeCompare(String(other.id))
  );
}
