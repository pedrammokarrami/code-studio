/* ONE ROOM — the rules that keep the mission state consistent across the UI.
 *
 * A world is a projection of the mission snapshot, so two worlds of the same
 * mission are ordered by the server's own revision. An approval card belongs to
 * one mission and is gone once the mission is closed; a preview is a result of
 * the finished build, never an unanswered approval.
 *
 * No DOM and no three.js: `node:test` checks every rule directly.
 */

export const CLOSED_MISSION = new Set(['COMPLETED', 'CANCELLED', 'ANSWERED']);

/** True when an incoming world is older than the one the room already shows. */
export function isOlderWorld(current, incoming) {
  if (!current || !incoming) return false;
  if (current.mission?.id !== incoming.mission?.id) return false;
  const currentAt = Number(current.generatedAt);
  const incomingAt = Number(incoming.generatedAt);
  if (Number.isFinite(currentAt) && Number.isFinite(incomingAt)) {
    if (incomingAt < currentAt) return true;
    if (incomingAt === currentAt) {
      const currentRevision = Number(current.revision);
      const incomingRevision = Number(incoming.revision);
      if (Number.isFinite(currentRevision) && Number.isFinite(incomingRevision) && incomingRevision < currentRevision) return true;
    }
  }
  return false;
}

/** True when the room moved to another mission (including no mission at all). */
export function missionChanged(currentId, nextId) {
  return (currentId || null) !== (nextId || null);
}

/**
 * The approval cards the founder can still answer: an approval answered in the
 * world is absent from it, a dismissed card is hidden only for this mission, and
 * a closed mission has none at all — no stale question survives COMPLETED.
 */
export function approvalCards(world, dismissed = new Set()) {
  if (!world) return [];
  if (CLOSED_MISSION.has(world.mission?.status)) return [];
  return (world.approvals || []).filter((item) => !dismissed.has(item.id));
}

/**
 * What the built-project card can do, read from the mission and the preview:
 * a finished mission with its report may open its project; while the preview is
 * live it opens at once, otherwise it starts it. It is a result, not an approval.
 */
export function previewCard(world) {
  const preview = world?.preview || {};
  const state = preview.state || 'closed';
  const live = state === 'live';
  const completed = world?.mission?.status === 'COMPLETED';
  const hasReport = (world?.artifacts || []).some((artifact) => artifact.id === 'report' || artifact.kind === 'report');
  const ready = completed && hasReport;
  return {
    state,
    live,
    completed,
    ready,
    action: live ? 'open-preview' : 'preview',
    show: ready && live,
    canOpen: ready || live,
    busy: state === 'starting',
    error: preview.error || null,
    note: preview.note || null,
  };
}
