import fsp from 'node:fs/promises';
import path from 'node:path';
import { fallbackBlueprint, selectBlueprint } from './blueprints/index.js';
import { licenseRisk } from './research.js';
import { requestTextOf } from './spec.js';
import { ensureDir, runCommand, truncate } from './util.js';

/**
 * Technical proof for the research step.
 *
 * A chosen candidate is not trusted because its README says so: it is installed
 * and loaded in a sandbox inside the mission's workspace, its licence is read
 * from the installed manifest, its freshness from the registry's own release
 * date and its vulnerabilities from a real `npm audit`. A candidate that cannot
 * be installed or does not load is recorded as rejected with the reason; the
 * result is kept in the mission record and read by the planner.
 */

const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'using', 'build', 'create', 'complete', 'make', 'app', 'application', 'site', 'website', 'small', 'team', 'user']);

function persian(text) {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

/** The query the candidate is searched for: English words of the request, or the blueprint's own word. */
export function pickQuery(mission, blueprint) {
  const words = requestTextOf(mission).toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || [];
  const good = words.filter((word) => !STOP.has(word));
  if (good.length) return good.slice(0, 3).join(' ');
  const keyword = (blueprint?.keywords || []).find((word) => /^[a-z][a-z -]*$/.test(word)) || 'website';
  return keyword;
}

async function probeOne(item, { sandbox, query }) {
  const dir = path.join(sandbox, item.name.replace(/[^\w.-]/g, '_'));
  await ensureDir(dir);
  await fsp.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'probe', private: true, type: 'module' }));

  const evidence = {
    name: item.name,
    query,
    url: item.url,
    claimedLicense: item.license || 'unknown',
    decision: 'rejected',
    reason: '',
  };

  const install = await runCommand('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', item.name], {
    cwd: dir,
    timeoutMs: 30000,
  });
  evidence.install = { ok: install.exitCode === 0, exitCode: install.exitCode, output: truncate(install.output, 300) };
  if (!evidence.install.ok) {
    evidence.reason = install.timedOut ? 'did not install (timed out after 30 s)' : `did not install (exit ${install.exitCode})`;
    return evidence;
  }

  // Does it really load in this runtime?
  const load = await runCommand(
    process.execPath,
    ['--input-type=module', '-e', `await import(${JSON.stringify(item.name)}); console.log('loaded')`],
    { cwd: dir, timeoutMs: 15000 },
  );
  evidence.capability = { ok: load.exitCode === 0, exitCode: load.exitCode, output: truncate(load.output, 240) };

  // The licence and the version from the installed package itself, not the README.
  try {
    const manifest = JSON.parse(
      await fsp.readFile(path.join(dir, 'node_modules', ...item.name.split('/'), 'package.json'), 'utf8'),
    );
    evidence.installedVersion = manifest.version || null;
    evidence.license = typeof manifest.license === 'string' ? manifest.license : manifest.license?.type || item.license || 'unknown';
  } catch {
    evidence.license = item.license || 'unknown';
  }
  evidence.licenseRisk = licenseRisk(evidence.license);

  // Freshness from the registry record that found the candidate.
  if (item.date) {
    const days = Math.round((Date.now() - Date.parse(item.date)) / 86400000);
    evidence.maintenance = {
      lastRelease: item.date,
      daysSinceRelease: Number.isFinite(days) ? days : null,
      stale: Number.isFinite(days) && days > 450,
    };
  } else {
    evidence.maintenance = { lastRelease: null, daysSinceRelease: null, stale: false };
  }

  // Vulnerabilities from a real audit in the sandbox.
  const audit = await runCommand('npm', ['audit', '--json'], { cwd: dir, timeoutMs: 25000 });
  try {
    const start = audit.output.indexOf('{');
    const parsed = JSON.parse(start >= 0 ? audit.output.slice(start) : audit.output);
    const totals = parsed.metadata?.vulnerabilities || null;
    evidence.vulnerabilities = totals
      ? { info: totals.info || 0, low: totals.low || 0, moderate: totals.moderate || 0, high: totals.high || 0, critical: totals.critical || 0, total: totals.total ?? 0 }
      : null;
  } catch {
    evidence.vulnerabilities = null;
  }

  if (!evidence.capability.ok) {
    evidence.reason = `installed but did not load (exit ${load.exitCode})`;
    return evidence;
  }
  if (evidence.licenseRisk !== 'permissive') {
    evidence.reason = `licence ${evidence.license} is ${evidence.licenseRisk}, not permissive`;
    return evidence;
  }
  if (evidence.maintenance?.stale) {
    evidence.reason = `stale: last release ${evidence.maintenance.daysSinceRelease} days ago`;
    return evidence;
  }
  const vulns = evidence.vulnerabilities || {};
  if ((vulns.high || 0) + (vulns.critical || 0) > 0) {
    evidence.reason = `${vulns.high || 0} high and ${vulns.critical || 0} critical vulnerabilities in a real audit`;
    return evidence;
  }
  evidence.decision = 'accepted';
  evidence.reason = [
    'installs and loads',
    `licence ${evidence.license} (permissive)`,
    evidence.maintenance?.lastRelease ? `last release ${String(evidence.maintenance.lastRelease).slice(0, 10)}` : '',
    evidence.vulnerabilities ? `${evidence.vulnerabilities.total || 0} advisories in the audit` : 'audit unavailable',
  ]
    .filter(Boolean)
    .join('; ');
  return evidence;
}

/**
 * Search one candidate for this request and prove it: install, load, licence,
 * freshness, vulnerabilities. Returns the record that goes into the mission.
 */
export async function probeTechnical(mission, { settings = {}, sandbox } = {}) {
  const at = new Date().toISOString();
  const lang = persian(mission?.prompt) ? 'fa' : 'en';
  const empty = { at, lang, ran: false, reason: '', query: null, candidates: [], accepted: [], rejected: [] };
  if (settings.researchOffline) return { ...empty, reason: 'research is in offline mode' };
  if (!sandbox) return { ...empty, reason: 'no sandbox directory was given' };

  const blueprint = selectBlueprint(requestTextOf(mission)).blueprint || fallbackBlueprint;
  const query = pickQuery(mission, blueprint);

  let item = null;
  try {
    const response = await fetch(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=5`, {
      headers: { accept: 'application/json', 'user-agent': 'code-studio-probe' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const first = (data.objects || [])
      .map((entry) => ({
        name: entry.package?.name,
        version: entry.package?.version || '',
        license: entry.package?.license || 'unknown',
        date: entry.package?.date || null,
        url: entry.package?.links?.npm || `https://www.npmjs.com/package/${entry.package?.name}`,
        description: truncate(entry.package?.description || '', 160),
      }))
      .find((candidate) => candidate.name && /^(@[\w.-]+\/)?[\w.-]+$/.test(candidate.name));
    item = first || null;
  } catch (error) {
    return { ...empty, query, reason: `npm registry unreachable: ${error.message}` };
  }
  if (!item) return { ...empty, query, reason: 'no candidate matched the request' };

  const candidate = await probeOne(item, { sandbox, query });
  return {
    at,
    lang,
    ran: true,
    query,
    candidates: [candidate],
    accepted: candidate.decision === 'accepted' ? [candidate.name] : [],
    rejected: candidate.decision === 'accepted' ? [] : [{ name: candidate.name, reason: candidate.reason }],
  };
}

/** One chat line with what the technical proof really did, in the founder's language. */
export function probeMessage(probe) {
  if (!probe?.ran) return '';
  const fa = probe.lang === 'fa';
  const lines = fa
    ? [`آزمایش فنی روی یک گزینه («${probe.candidates[0]?.name || probe.query}»):`]
    : [`Technical proof on one candidate (“${probe.candidates[0]?.name || probe.query}”):`];
  for (const candidate of probe.candidates || []) {
    lines.push(
      fa
        ? `• ${candidate.name} — ${candidate.decision === 'accepted' ? 'پذیرفته شد' : 'رد شد'}: ${candidate.reason}`
        : `• ${candidate.name} — ${candidate.decision === 'accepted' ? 'accepted' : 'rejected'}: ${candidate.reason}`,
    );
  }
  return lines.join('\n');
}

/** What planning reads of the proof: what was accepted, what was rejected and why. */
export function probeBrief(mission) {
  const probe = mission?.probes;
  if (!probe?.ran) return '';
  const lines = ['Technical proof already run for this request:'];
  for (const candidate of probe.candidates || []) {
    lines.push(`- ${candidate.name}: ${candidate.decision} — ${candidate.reason}`);
  }
  return `\n\n${lines.join('\n')}`;
}

/** What the API shows of the technical proof. */
export function publicProbes(probe) {
  if (!probe) return null;
  return {
    ran: Boolean(probe.ran),
    reason: probe.reason || null,
    query: probe.query || null,
    accepted: probe.accepted || [],
    rejected: probe.rejected || [],
    candidates: (probe.candidates || []).map((candidate) => ({
      name: candidate.name,
      decision: candidate.decision,
      reason: candidate.reason,
      license: candidate.license || null,
      licenseRisk: candidate.licenseRisk || null,
      capability: candidate.capability || null,
      maintenance: candidate.maintenance || null,
      vulnerabilities: candidate.vulnerabilities || null,
    })),
  };
}
