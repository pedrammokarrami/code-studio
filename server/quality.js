import fsp from 'node:fs/promises';
import path from 'node:path';
import { completeJson, hasProvider } from './agents/llm.js';

/**
 * The product quality system and the independent auditor.
 *
 * Two scorecards are computed from what really exists on disk and in the
 * evidence — never from the builder's claim: engineering quality (correctness,
 * security, performance, tests, accessibility) and product quality (user value,
 * usability, differentiation, completeness, business viability). The auditor did
 * not build the work: it reads the workspace itself, scores the criteria, gives
 * a written reason for every score, and can reject the product back to the phase
 * that owns the shortfall. Passing the technical tests never means the product
 * passed: the two scores stand on their own.
 */

const MAX_DOCS = 12;
const MAX_SCAN_BYTES = 200_000;

function persian(text) {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

function clamp(value, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

/** One HTML document, held to what a finished page carries. */
export function checkHtml(html, name = 'index.html') {
  const issues = [];
  if (!/<html[^>]*\blang=["'][^"']+["']/i.test(html)) issues.push('no lang on <html>');
  if (!/<title>[^<]{2,}<\/title>/i.test(html)) issues.push('no <title>');
  if (!/<meta[^>]+name=["']viewport["']/i.test(html)) issues.push('no viewport meta');
  if (!/<h1\b/i.test(html)) issues.push('no <h1>');
  if (!/<main\b|role=["']main["']/i.test(html)) issues.push('no <main> landmark');
  const images = html.match(/<img\b[^>]*>/gi) || [];
  const noAlt = images.filter((tag) => !/\balt=/i.test(tag)).length;
  if (noAlt) issues.push(`${noAlt} image(s) without alt`);
  const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/gi) || [];
  const mute = buttons.filter((button) => {
    const inner = button.replace(/<[^>]+>/g, '').trim();
    return !inner && !/aria-label=|title=/i.test(button);
  }).length;
  if (mute) issues.push(`${mute} button(s) without an accessible name`);
  const inputs = html.match(/<input\b[^>]*>/gi) || [];
  const loose = inputs.filter((input) => !/aria-label=|title=|<label/i.test(input) && !/<label\b/i.test(html)).length;
  if (loose) issues.push(`${loose} input(s) without a label`);
  const score = clamp(100 - issues.length * 14);
  return { name, score, issues };
}

/** Read the built workspace: its pages, their size and any outside script. */
export async function scanWorkspace(dir) {
  const result = { documents: [], bytes: 0, thirdPartyScripts: 0, scanned: 0 };
  if (!dir) return { ...result, score: 60, issues: ['no workspace to scan'] };
  let entries = [];
  try {
    entries = await fsp.readdir(dir, { recursive: true, withFileTypes: true });
  } catch {
    return { ...result, score: 60, issues: ['the workspace could not be read'] };
  }
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath || entry.path || dir, entry.name));
  for (const file of files) {
    const relative = path.relative(dir, file).replace(/\\/g, '/');
    if (/(^|\/)(node_modules|\.git|data|tests)\//.test(relative)) continue;
    let stat = null;
    try {
      stat = await fsp.stat(file);
    } catch {
      continue;
    }
    const isPage = /\.html?$/i.test(file) && result.documents.length < MAX_DOCS;
    const isPublic = /^(public|site|src|dist)\//.test(relative) || !relative.includes('/');
    if (isPublic) {
      result.bytes += stat.size;
      if (isPage && stat.size <= MAX_SCAN_BYTES) {
        const html = await fsp.readFile(file, 'utf8').catch(() => '');
        if (html) {
          result.documents.push(checkHtml(html, relative));
          result.thirdPartyScripts += (html.match(/<script[^>]+src=["']https?:\/\//gi) || []).length;
        }
      } else if (/\.js$/i.test(file) && stat.size <= MAX_SCAN_BYTES) {
        const js = await fsp.readFile(file, 'utf8').catch(() => '');
        result.thirdPartyScripts += (js.match(/https?:\/\/[^\s"']+\.js\b/gi) || []).length;
      }
    }
  }
  result.scanned = files.length;
  const scores = result.documents.map((doc) => doc.score);
  result.score = scores.length ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : 60;
  result.issues = result.documents.flatMap((doc) => doc.issues.map((issue) => `${doc.name}: ${issue}`));
  return result;
}

/* ---------- the two scorecards ---------- */

export function scoreEngineering({ mission, verification, scan }) {
  const tasks = Object.values(mission?.tasks || {});
  const verified = tasks.filter((task) => task.evidence?.verified).length;
  const correctness = tasks.length ? clamp((100 * verified) / tasks.length) : 0;

  const projectTests = verification?.tests || { total: 0, passed: 0, failed: 0 };
  const taskTotals = tasks.reduce(
    (sum, task) => ({
      passed: sum.passed + (task.evidence?.tests?.passed || 0),
      total: sum.total + (task.evidence?.tests?.total || 0),
    }),
    { passed: 0, total: 0 },
  );
  const testsTotal = projectTests.total || taskTotals.total;
  const testsPassed = projectTests.total ? projectTests.passed : taskTotals.passed;
  const tests = testsTotal ? clamp((100 * testsPassed) / testsTotal) : 55;

  const securityInfo = verification?.security || {};
  let security = 90;
  const problems = (securityInfo.licenses?.problems || []).length;
  if (securityInfo.auditExitCode !== undefined && securityInfo.auditExitCode !== 0) security = 45;
  security = clamp(security - problems * 20);

  let performance = 100;
  if ((scan.bytes || 0) > 4_000_000) performance = 55;
  else if ((scan.bytes || 0) > 1_500_000) performance = 70;
  else if ((scan.bytes || 0) > 600_000) performance = 85;
  if ((scan.thirdPartyScripts || 0) > 2) performance = clamp(performance - 10);
  if ((scan.thirdPartyScripts || 0) > 5) performance = clamp(performance - 10);

  const accessibility = Number.isFinite(scan.score) ? scan.score : 60;

  const score = clamp(
    correctness * 0.25 + tests * 0.25 + security * 0.15 + performance * 0.1 + accessibility * 0.25,
  );
  return {
    score,
    criteria: { correctness, security, performance, tests, accessibility },
    bases: {
      correctness: `${verified}/${tasks.length} task(s) verified by their own tests`,
      tests: testsTotal ? `${testsPassed}/${testsTotal} test(s) passed` : 'no test run to judge',
      security: `${securityInfo.auditNote || 'dependency audit not run'} · ${problems} licence problem(s)`,
      performance: `${Math.round((scan.bytes || 0) / 1024)} KB scanned · ${scan.thirdPartyScripts || 0} outside script(s)`,
      accessibility: `${scan.documents?.length || 0} page(s) scanned${scan.issues?.length ? ` · ${scan.issues.slice(0, 3).join('; ')}` : ''}`,
    },
  };
}

export function scoreProduct({ mission, scan }) {
  const venture = mission?.venture || null;
  const evidenceAvailable = (venture?.evidence?.sources || []).some((source) => source.ok);
  const neutral = 60;
  const value = evidenceAvailable && Number.isFinite(venture?.scores?.value) ? venture.scores.value : neutral;
  const differentiation = evidenceAvailable && Number.isFinite(venture?.scores?.differentiation) ? venture.scores.differentiation : neutral;

  const tasks = Object.values(mission?.tasks || {});
  const verified = tasks.filter((task) => task.evidence?.verified).length;
  const completeness = tasks.length ? clamp((100 * verified) / tasks.length) : 0;

  const usability = Number.isFinite(scan.score) ? scan.score : 60;

  let viability = 65;
  if (mission?.pathways?.ran && mission.pathways.judge?.winner) {
    const winner = (mission.pathways.pathways || []).find((pathway) => pathway.id === mission.pathways.judge.winner);
    viability = winner?.businessPotential === 'high' ? 85 : winner?.businessPotential === 'low' ? 55 : 70;
  }

  const score = clamp(value * 0.25 + differentiation * 0.2 + completeness * 0.25 + usability * 0.2 + viability * 0.1);
  return {
    score,
    criteria: { value, usability, differentiation, completeness, viability },
    bases: {
      value: evidenceAvailable ? 'venture check on real sources' : 'no market evidence was available to judge',
      differentiation: evidenceAvailable ? 'venture check on real sources' : 'no market evidence was available to judge',
      usability: `${scan.documents?.length || 0} page(s) scanned for language, title, landmarks and labels`,
      completeness: `${verified}/${tasks.length} promised part(s) delivered and verified`,
      viability: mission?.pathways?.ran ? `winning pathway business potential: ${(mission.pathways.pathways || []).find((pathway) => pathway.id === mission.pathways.judge.winner)?.businessPotential || 'medium'}` : 'no pathways competition was run',
    },
  };
}

/** The verdict from the two scorecards, and the phase the shortfall belongs to. */
export function auditVerdict(engineering, product) {
  const passed = engineering.score >= 75 && product.score >= 55;
  if (passed) return { passed, returnTo: null };
  let returnTo = 'build';
  if (product.score < 55 && product.criteria.differentiation < 40) returnTo = 'venture';
  else if (product.score < 55 && product.criteria.completeness < 75) returnTo = 'build';
  else if (engineering.score < 75 && engineering.criteria.accessibility < 75) returnTo = 'build';
  else if (product.score < 55) returnTo = 'plan';
  return { passed, returnTo };
}

export function auditReasons(engineering, product, verdict) {
  const reasons = [];
  const weak = [];
  if (engineering.criteria.tests < 100) weak.push(`tests ${engineering.criteria.tests}/100 (${engineering.bases.tests})`);
  if (engineering.criteria.accessibility < 75) weak.push(`accessibility ${engineering.criteria.accessibility}/100 (${engineering.bases.accessibility})`);
  if (engineering.criteria.security < 75) weak.push(`security ${engineering.criteria.security}/100 (${engineering.bases.security})`);
  if (product.criteria.completeness < 75) weak.push(`completeness ${product.criteria.completeness}/100 (${product.bases.completeness})`);
  if (product.criteria.differentiation < 40) weak.push(`differentiation ${product.criteria.differentiation}/100`);
  if (verdict.passed) {
    reasons.push(
      `Engineering ${engineering.score}/100 and product ${product.score}/100 clear the bar (75 and 55).`,
      `Tests: ${engineering.bases.tests}. Accessibility: ${engineering.bases.accessibility}.`,
      `Product: ${product.bases.completeness}; usability: ${product.bases.usability}.`,
    );
    if (weak.length) reasons.push(`Still below the full bar: ${weak.join('; ')}.`);
  } else {
    reasons.push(`Rejected: engineering ${engineering.score}/100 (bar 75), product ${product.score}/100 (bar 55).`);
    if (weak.length) reasons.push(...weak);
    reasons.push(`Returned to the owning phase: ${verdict.returnTo}.`);
  }
  return reasons;
}

/* ---------- the independent auditor ---------- */

/**
 * Audit what was built. The auditor reads the workspace itself and scores from
 * the artefacts and the evidence — never from the builder's summary. With a
 * model endpoint a separate call (given only the scorecards, the criteria and
 * the bases, never the builder's conversation) reviews the verdict.
 */
export async function runAudit({ mission, verification, dir, provider = null }) {
  const scan = await scanWorkspace(dir);
  const engineering = scoreEngineering({ mission, verification, scan });
  const product = scoreProduct({ mission, scan });
  const verdict = auditVerdict(engineering, product);
  const reasons = auditReasons(engineering, product, verdict);
  const lang = persian(mission?.prompt) ? 'fa' : 'en';

  let source = 'factory';
  let scores = { engineering: engineering.score, product: product.score };
  let finalVerdict = verdict;

  if (hasProvider(provider)) {
    try {
      const result = await completeJson({
        provider,
        maxTokens: 500,
        timeoutMs: 30000,
        system:
          'You are the independent auditor of a software factory. You did not build the work. Two scorecards were measured ' +
          'from the artefacts; review them and keep or adjust the scores only when the basis supports it. Answer with JSON ' +
          'only: {"engineering": 0-100, "product": 0-100, "reasons": ["…"]}',
        user: `Language: ${lang === 'fa' ? 'Persian' : 'English'}\nEngineering scorecard: ${JSON.stringify(engineering)}\nProduct scorecard: ${JSON.stringify(product)}\nMeasured verdict: ${JSON.stringify(verdict)}`,
      });
      const eng = Number(result?.engineering);
      const prod = Number(result?.product);
      const written = (Array.isArray(result?.reasons) ? result.reasons : []).map((reason) => String(reason || '').trim()).filter(Boolean).slice(0, 4);
      if (Number.isFinite(eng) && eng >= 0 && eng <= 100 && Number.isFinite(prod) && prod >= 0 && prod <= 100) {
        source = 'model';
        scores = { engineering: Math.round(eng), product: Math.round(prod) };
        finalVerdict = auditVerdict({ ...engineering, score: scores.engineering }, { ...product, score: scores.product });
        if (written.length) reasons.splice(0, reasons.length, ...written);
      }
    } catch {
      // The measured scorecards stand.
    }
  }

  return {
    at: new Date().toISOString(),
    lang,
    source,
    verdict: finalVerdict.passed ? 'passed' : 'rejected',
    returnTo: finalVerdict.returnTo,
    scores,
    criteria: { ...engineering.criteria, ...product.criteria },
    bases: { ...engineering.bases, ...product.bases },
    reasons,
    evidence: {
      documents: scan.documents || [],
      bytes: scan.bytes || 0,
      thirdPartyScripts: scan.thirdPartyScripts || 0,
    },
  };
}

/** The chat line: both scores, the verdict and why. */
export function auditMessage(audit) {
  if (!audit) return '';
  const fa = audit.lang === 'fa';
  const n = (value) => (fa ? String(value).replace(/[0-9]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]) : String(value));
  const head = fa
    ? `داور مستقل (بدون اینکه خودش ساخته باشد) ارزیابی کرد: کیفیت مهندسی ${n(audit.scores.engineering)} از ۱۰۰، کیفیت محصول ${n(audit.scores.product)} از ۱۰۰ — ${audit.verdict === 'passed' ? 'پذیرفته شد' : 'رد شد'}.`
    : `The independent auditor (it built nothing here) scored it: engineering quality ${audit.scores.engineering}/100, product quality ${audit.scores.product}/100 — ${audit.verdict === 'passed' ? 'passed' : 'rejected'}.`;
  const lines = [head];
  for (const reason of (audit.reasons || []).slice(0, 4)) lines.push(`• ${reason}`);
  if (audit.verdict === 'rejected' && audit.returnTo) {
    lines.push(fa ? `کار به فاز مسئول برگشت: ${audit.returnTo}.` : `Returned to the owning phase: ${audit.returnTo}.`);
  }
  return lines.join('\n');
}

/** What the API shows of the audit. */
export function publicAudit(audit) {
  if (!audit) return null;
  return {
    verdict: audit.verdict,
    returnTo: audit.returnTo || null,
    scores: audit.scores,
    criteria: audit.criteria,
    reasons: audit.reasons,
    source: audit.source,
  };
}
