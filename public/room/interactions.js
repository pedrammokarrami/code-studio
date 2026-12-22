/* Startup Campus — interactive room stations.
 *
 * Pure JavaScript (no THREE, no DOM): the room client turns these station
 * definitions into real pick targets and real contextual panels. Every value is
 * derived from the world the server already sends:
 *
 *   workstation   the real desk and the employee the mission placed there
 *   meeting       the real department head and the people waiting on the founder
 *   equipment     the room's real output and its room-specific equipment list
 *   display       the room's real state, counts, progress and approval
 *
 * A station is never a fake button: when the mission has nothing for it, its
 * panel says so.
 */

import { activityOf, activityWord, roomActivity, waitingActors } from './activity.js';

export const STATION_KINDS = Object.freeze(['workstation', 'meeting', 'equipment', 'display']);

export const STATION_WORDS = Object.freeze({
  en: {
    workstation: 'Workstation',
    meeting: 'Meeting space',
    equipment: 'Equipment',
    display: 'Information display',
    states: { active: 'Working', idle: 'Ready', locked: 'Locked', waiting: 'Waiting for approval', blocked: 'Stopped', offline: 'Offline' },
  },
  fa: {
    workstation: 'ایستگاه کاری',
    meeting: 'فضای جلسه',
    equipment: 'تجهیزات',
    display: 'صفحهٔ اطلاعات',
    states: { active: 'در حال کار', idle: 'آماده', locked: 'قفل', waiting: 'منتظر تأیید', blocked: 'متوقف', offline: 'آفلاین' },
  },
});

/** The room-specific equipment proposed by the architecture document. */
export const ROOM_EQUIPMENT = Object.freeze({
  strategy: [
    { label: 'Decision table', labelFa: 'میز تصمیم‌گیری' },
    { label: 'Strategy board', labelFa: 'تختهٔ استراتژی' },
  ],
  research: [
    { label: 'Source bench', labelFa: 'میز منابع' },
    { label: 'Market board', labelFa: 'تختهٔ بازار' },
  ],
  product: [
    { label: 'Prototype bench', labelFa: 'میز نمونه‌سازی' },
    { label: '3D printer', labelFa: 'چاپگر سه‌بعدی' },
    { label: 'Specification board', labelFa: 'تختهٔ مشخصات' },
  ],
  engineering: [
    { label: 'Build rack', labelFa: 'رک ساخت' },
    { label: 'Test bench', labelFa: 'میز آزمون' },
  ],
  design: [
    { label: 'Drafting table', labelFa: 'میز طراحی' },
    { label: 'Design system board', labelFa: 'تختهٔ سیستم طراحی' },
  ],
  marketing: [
    { label: 'Campaign camera', labelFa: 'دوربین کمپین' },
    { label: 'Campaign board', labelFa: 'تختهٔ کمپین' },
  ],
  sales: [
    { label: 'CRM terminal', labelFa: 'پایانهٔ CRM' },
    { label: 'Pipeline board', labelFa: 'تختهٔ قیف فروش' },
  ],
  finance: [
    { label: 'Ledger cabinet', labelFa: 'کمد دفاتر' },
    { label: 'Finance board', labelFa: 'تختهٔ مالی' },
  ],
  legal: [
    { label: 'Filing cabinet', labelFa: 'کمد بایگانی' },
    { label: 'Compliance board', labelFa: 'تختهٔ انطباق' },
  ],
  support: [
    { label: 'Headset station', labelFa: 'ایستگاه هدست' },
    { label: 'Triage board', labelFa: 'تختهٔ دسته‌بندی' },
  ],
  operations: [
    { label: 'Planning stand', labelFa: 'پایهٔ برنامه‌ریزی' },
    { label: 'Kanban board', labelFa: 'تختهٔ کانبان' },
  ],
  creative: [
    { label: 'Studio softbox', labelFa: 'سافت‌باکس استودیو' },
    { label: 'Creative board', labelFa: 'تختهٔ خلاقیت' },
  ],
  data: [
    { label: 'Data rack', labelFa: 'رک داده' },
    { label: 'Metrics board', labelFa: 'تختهٔ شاخص' },
  ],
});

/** The room's equipment list, or an empty list for an unknown room. */
export function equipmentForRoom(roomId) {
  return ROOM_EQUIPMENT[roomId] || [];
}

function stationId(roomId, kind, index) {
  return `${roomId}:${kind}:${index}`;
}

/** A station id back into its room, kind and index, or null. */
export function parseStationId(id) {
  const parts = String(id || '').split(':');
  if (parts.length !== 3) return null;
  const [roomId, kind, rawIndex] = parts;
  if (!roomId || !STATION_KINDS.includes(kind)) return null;
  const index = Number(rawIndex);
  if (!Number.isInteger(index) || index < 0) return null;
  return { roomId, kind, index };
}

function labelFor(kind, index, lang = 'en') {
  const words = STATION_WORDS[lang] || STATION_WORDS.en;
  if (kind === 'workstation') return `${words.workstation} ${index + 1}`;
  return words[kind] || kind;
}

function labelPair(kind, index) {
  return {
    label: labelFor(kind, index, 'en'),
    labelFa: labelFor(kind, index, 'fa'),
  };
}

/**
 * The pick targets of the rooms: three workstations per room (one at each real
 * desk), one meeting space at the department head, one equipment station in the
 * free outer corner and one information display at the department sign.
 */
export function hotspotsFor(rooms) {
  const list = [];
  for (const room of Array.isArray(rooms) ? rooms : []) {
    if (!room || !room.id) continue;
    const north = room.side === 'north';
    const back = north ? -1 : 1;
    const freeSide = north ? 1 : -1;
    const desks = Array.isArray(room.desks) ? room.desks : [];
    desks.forEach((desk, index) => {
      const names = labelPair('workstation', index);
      list.push({
        id: stationId(room.id, 'workstation', index),
        roomId: room.id,
        kind: 'workstation',
        index,
        at: [Number(desk[0]), 1.06, Number(desk[2])],
        size: [1.5, 0.72, 1.12],
        ...names,
      });
    });
    const head = Array.isArray(room.head) ? room.head : [room.x, 0, room.z];
    const meeting = labelPair('meeting', 0);
    list.push({
      id: stationId(room.id, 'meeting', 0),
      roomId: room.id,
      kind: 'meeting',
      index: 0,
      at: [Number(head[0]), 1.22, Number(head[2])],
      size: [1.72, 1.5, 1.08],
      ...meeting,
    });
    const equipment = labelPair('equipment', 0);
    list.push({
      id: stationId(room.id, 'equipment', 0),
      roomId: room.id,
      kind: 'equipment',
      index: 0,
      at: [
        Number((room.x + freeSide * (room.w / 2 - 0.78)).toFixed(3)),
        0.92,
        Number((room.z + back * (room.d / 2 - 0.8)).toFixed(3)),
      ],
      size: [1.18, 1.62, 0.92],
      ...equipment,
    });
    const door = Array.isArray(room.door) ? room.door : [room.x, 0, room.z];
    const display = labelPair('display', 0);
    list.push({
      id: stationId(room.id, 'display', 0),
      roomId: room.id,
      kind: 'display',
      index: 0,
      at: [Number(door[0]), 2.64, Number(door[2])],
      size: [1.92, 0.52, 0.42],
      ...display,
    });
  }
  return list;
}

/** Real values behind one station, derived from the mission the server sent. */
export function resolveStation(world, id) {
  const parsed = parseStationId(id);
  if (!parsed || !world) return null;
  const { roomId, kind, index } = parsed;
  const room = (world.rooms || []).find((item) => item.id === roomId);
  if (!room) return null;
  if (kind === 'workstation' && index >= (room.desks || []).length) return null;
  const actors = (world.actors || []).filter((actor) => actor.dept === roomId);
  const artifacts = (world.artifacts || []).filter((artifact) => artifact.dept === roomId);
  const approvals = (world.approvals || []).filter((approval) => approval.dept === roomId);
  const approval =
    approvals.find((item) => item.id === room.approvalId) ||
    approvals.find((item) => item.blocking) ||
    approvals[0] ||
    null;
  const waiting = waitingActors(world).filter((actor) => actor.dept === roomId);
  const chief = actors.find((actor) => actor.role === 'chief') || null;
  const employees = actors.filter((actor) => actor.role !== 'chief');
  const desk = kind === 'workstation' ? room.desks[index] : null;
  let actor = null;
  if (kind === 'workstation') {
    actor =
      employees.find(
        (item) =>
          Array.isArray(item.at) &&
          Math.abs(Number(item.at[0]) - Number(desk[0])) < 0.05 &&
          Math.abs(Number(item.at[2]) - Number(desk[2])) < 0.05,
      ) || null;
  } else if (kind === 'meeting') {
    actor = waiting[0] || chief || employees[0] || null;
  } else if (kind === 'equipment') {
    actor = employees[0] || chief || null;
  } else {
    actor = chief || employees[0] || null;
  }
  const activity =
    kind === 'display' || kind === 'equipment'
      ? roomActivity(world, room, { connected: true })
      : actor
        ? activityOf(actor, world, { connected: true })
        : roomActivity(world, room, { connected: true });
  const words = STATION_WORDS.en;
  const names = labelPair(kind, index);
  return {
    id: stationId(roomId, kind, index),
    kind,
    index,
    label: names.label,
    labelFa: names.labelFa,
    room: {
      id: room.id,
      name: room.name,
      nameEn: room.nameEn,
      color: room.color,
      duty: room.duty,
      dutyEn: room.dutyEn,
      state: room.state,
      counts: room.counts || {},
      artifacts: Number(room.artifacts) || 0,
      approvalId: room.approvalId || null,
      desks: (room.desks || []).length,
    },
    state: room.state || 'locked',
    activity,
    actor,
    actors,
    waiting,
    employees,
    chief,
    approval,
    artifacts,
    equipment: equipmentForRoom(roomId),
    mission: {
      id: world.mission?.id || null,
      title: world.mission?.title || '',
      status: world.mission?.status || 'IDLE',
      stage: world.stage || world.mission?.stage || '',
      running: Boolean(world.mission?.running),
      error: world.mission?.error || '',
    },
    counts: room.counts || {},
    progress: world.progress ?? null,
    words,
  };
}

/** What the panel says, in the founder's language, from the real values only. */
export function stationLines(station, lang = 'en') {
  if (!station) return [];
  const fa = lang === 'fa';
  const words = STATION_WORDS[lang] || STATION_WORDS.en;
  const state = words.states[station.state] || station.state;
  const counts = station.counts || {};
  const tasks = Number(counts.tasks) || 0;
  const completed = Number(counts.completed) || 0;
  const running = Number(counts.running) || 0;
  const lines = [];

  if (station.kind === 'workstation') {
    lines.push(
      fa
        ? `ایستگاه کاری ${station.index + 1} از ${station.room.desks}`
        : `Workstation ${station.index + 1} of ${station.room.desks}`,
    );
    if (station.actor) {
      lines.push(
        fa
          ? `${station.actor.name} · ${activityWord(station.activity, lang)} · ${station.actor.taskStatus || ''}`
          : `${station.actor.name} · ${activityWord(station.activity, lang)} · ${station.actor.taskStatus || ''}`,
      );
      if (station.actor.duty) lines.push(fa ? `کار: ${station.actor.duty}` : `Task: ${station.actor.duty}`);
    } else {
      lines.push(fa ? 'همین حالا کسی پشت این میز نشسته نیست.' : 'No employee is seated at this workstation right now.');
    }
  } else if (station.kind === 'meeting') {
    lines.push(
      station.waiting.length
        ? fa
          ? `${station.waiting.length} نفر منتظر بنیان‌گذارند.`
          : `${station.waiting.length} ${station.waiting.length === 1 ? 'person is' : 'people are'} waiting for the founder.`
        : fa
          ? 'کسی منتظر بنیان‌گذار نیست.'
          : 'No one is waiting for the founder right now.',
    );
    if (station.approval) lines.push(station.approval.question || '');
    lines.push(fa ? `وضعیت اتاق: ${state}` : `Room state: ${state}`);
  } else if (station.kind === 'equipment') {
    lines.push(
      fa ? 'تجهیزات این اتاق:' : 'Equipment in this room:',
      ...station.equipment.map((item) => (fa ? item.labelFa : item.label)),
    );
    lines.push(
      station.artifacts.length
        ? fa
          ? `${station.artifacts.length} خروجی واقعی برای این اتاق ثبت شده است.`
          : `${station.artifacts.length} real ${station.artifacts.length === 1 ? 'output is' : 'outputs are'} recorded for this room.`
        : fa
          ? 'هنوز خروجی واقعی برای این اتاق ثبت نشده است.'
          : 'No real output has been recorded for this room yet.',
    );
  } else {
    lines.push(
      fa ? `وضعیت اتاق: ${state}` : `Room state: ${state}`,
      fa ? `فعالیت واقعی: ${activityWord(station.activity, lang)}` : `Real activity: ${activityWord(station.activity, lang)}`,
      fa
        ? `وظیفه‌ها: ${completed}/${tasks} تمام‌شده · ${running} در حال اجرا`
        : `Tasks: ${completed}/${tasks} completed · ${running} running`,
      fa
        ? `خروجی‌ها: ${station.artifacts.length}`
        : `Outputs: ${station.artifacts.length}`,
    );
    if (station.approval) lines.push(station.approval.question || '');
    lines.push(
      fa
        ? `مأموریت: ${station.mission.status}${station.mission.stage ? ` · ${station.mission.stage}` : ''}`
        : `Mission: ${station.mission.status}${station.mission.stage ? ` · ${station.mission.stage}` : ''}`,
    );
  }
  return lines.filter((line) => line !== null && line !== undefined && line !== '');
}

/** The one-line note the room sheet shows for a station kind. */
export function stationNote(kind, lang = 'en') {
  const fa = lang === 'fa';
  if (kind === 'workstation') return fa ? 'میز کار · کارمند و وظیفهٔ واقعی' : 'Desk · the real employee and task';
  if (kind === 'meeting') return fa ? 'جای جلسه · منتظر بنیان‌گذار' : 'Meeting space · waiting on the founder';
  if (kind === 'equipment') return fa ? 'تجهیزات · دستگاه اختصاصی اتاق' : 'Equipment · this room’s own device';
  if (kind === 'display') return fa ? 'صفحهٔ اطلاعات · وضعیت واقعی اتاق' : 'Information display · the room’s real state';
  return fa ? 'ایستگاه' : 'Station';
}

/** The real selectable station list of a room, for the room sheet. */
export function roomStations(room) {
  return hotspotsFor(room ? [room] : []);
}
