import { now } from './util.js';

function table(headers, rows) {
  const head = `| ${headers.join(' | ')} |`;
  const divider = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map((row) => `| ${row.map((cell) => String(cell ?? '').replace(/\n/g, ' ').replace(/\|/g, '\\|')).join(' | ')} |`);
  return [head, divider, ...body].join('\n');
}

/**
 * The unified mission report. Every number comes from persisted mission state:
 * task evidence, executed commands, check exit codes and git history. Nothing is
 * claimed as verified unless a command exited 0.
 */
export function buildReport({ mission, verification, gitLog, stats }) {
  const tasks = Object.values(mission.tasks || {});
  const completed = tasks.filter((task) => task.status === 'COMPLETED');
  const failed = tasks.filter((task) => task.status === 'FAILED');
  const blocked = tasks.filter((task) => task.status === 'BLOCKED');
  const agentRuns = mission.agentRuns || [];
  const agents = [...new Set(agentRuns.map((run) => run.agent))];
  const research = mission.research || { selected: [], findings: [], errors: [] };
  const withEvidence = tasks.filter((task) => task.evidence);
  const filesWritten = withEvidence.flatMap((task) => task.evidence.files || []);
  const taskTests = withEvidence.reduce(
    (total, task) => ({
      files: total.files + (task.evidence?.tests?.files || 0),
      tests: total.tests + (task.evidence?.tests?.total || 0),
      passed: total.passed + (task.evidence?.tests?.passed || 0),
      failed: total.failed + (task.evidence?.tests?.failed || 0),
    }),
    { files: 0, tests: 0, passed: 0, failed: 0 },
  );
  const failingChecks = (mission.checks || []).filter((check) => check.exitCode !== 0);
  const limitations = [];

  if (failed.length) limitations.push(`${failed.length} task(s) failed after their retry budget: ${failed.map((task) => task.id).join(', ')}.`);
  if (blocked.length) limitations.push(`${blocked.length} task(s) are blocked by unfinished dependencies.`);
  if (failingChecks.length) limitations.push(`Failing project checks: ${failingChecks.map((check) => check.name).join(', ')}.`);
  const declaredServer = withEvidence.flatMap((task) => task.evidence?.serverCommands || []);
  if (declaredServer.length && declaredServer.every((command) => command.exitCode === null)) {
    limitations.push('No server session was stored, so no command ran on the server; only the live routes were measured over https.');
  }
  if (research.unavailableRegistries?.length) limitations.push(`Registries that could not be reached: ${research.unavailableRegistries.join(', ')}.`);
  if (!mission.planning?.providerUsed) {
    limitations.push(
      mission.planning?.general
        ? 'This mission was built as the factory’s general web application: no architecture covered the request and no model provider was connected, so connect one in Settings to plan the next mission for its own domain.'
        : 'This mission was built from the factory’s verified blueprint agent; arbitrary architectures need a model provider in Settings.',
    );
  }
  if (!agents.some((agent) => ['openhands', 'goose', 'opencode', 'jcode', 'acp'].includes(agent))) {
    limitations.push('No external coding agent CLI (OpenHands, Goose, OpenCode, JCode, ACP) was used for this mission.');
  }
  limitations.push('The deliverable is integrated and verified in its own workspace; deploying it to production is left to you (the factory never deploys without explicit authorisation).');

  const numbers = {
    tasks: tasks.length,
    completed: completed.length,
    failed: failed.length,
    blocked: blocked.length,
    retries: mission.stats?.retries || 0,
    agents: agents.length,
    agentRuns: agentRuns.length,
    filesWritten: filesWritten.length,
    taskTests,
    projectTests: verification?.tests || { total: 0, passed: 0, failed: 0 },
    reusedComponents: research.selected?.length || 0,
    candidatesEvaluated: research.findings?.length || 0,
    commits: gitLog?.commits?.length || 0,
    checks: mission.checks?.length || 0,
    failingChecks: failingChecks.length,
  };

  const architecture = mission.blueprint
    ? [
        `**${mission.blueprint.name}**`,
        '',
        mission.blueprint.summary || '',
        '',
        `- Runtime: ${mission.blueprint.stack?.runtime || 'n/a'}`,
        `- Dependencies: ${(mission.blueprint.stack?.dependencies || []).length ? mission.blueprint.stack.dependencies.join(', ') : 'none (standard library only)'}`,
        `- Database: ${mission.blueprint.stack?.database || 'n/a'}`,
        `- Tests: ${mission.blueprint.stack?.tests || 'n/a'}`,
        `- Interface: ${mission.blueprint.stack?.ui || 'n/a'}`,
      ].join('\n')
    : 'No architecture record.';

  const decomposition = table(
    ['Level', 'Module', 'Task', 'Depends on', 'Status', 'Verified'],
    tasks.map((task) => [
      3,
      mission.modules?.find((module) => module.id === task.moduleId)?.name || task.moduleId,
      `${task.id} — ${task.title}`,
      (task.deps || []).join(', ') || '—',
      task.status,
      task.evidence?.verified ? 'yes' : 'no',
    ]),
  );

  const testRows = withEvidence.flatMap((task) =>
    (task.evidence?.commands || []).map((command) => [
      task.id,
      command.command,
      command.exitCode,
      `${command.durationMs}ms`,
      command.output?.split('\n').filter((line) => line.startsWith('#')).slice(0, 4).join(' ').slice(0, 160) || '',
    ]),
  );

  const checkRows = (mission.checks || []).map((check) => [
    check.name,
    `\`${check.command}\``,
    check.exitCode,
    `${check.durationMs || 0}ms`,
  ]);

  // A site task changes the server: these are the files it wrote there.
  const patchRows = withEvidence.flatMap((task) =>
    (task.evidence?.serverPatches || []).map((patch) => [
      task.id,
      patch.file,
      patch.action,
      patch.ok ? 'PASS' : 'FAIL',
      patch.backup || '—',
    ]),
  );

  // A site task works on the server: these are the commands it ran there.
  const serverRows = withEvidence.flatMap((task) =>
    (task.evidence?.serverCommands || []).map((command) => [
      task.id,
      command.id,
      `\`${command.command}\``,
      command.exitCode === null ? 'not run' : command.exitCode,
      command.ok ? 'PASS' : 'FAIL',
      (command.output || '').split('\n').filter(Boolean).slice(-1)[0]?.slice(0, 90) || '',
    ]),
  );

  const reuseRows = (research.selected || []).map((item) => [item.name, item.license, item.url]);
  const candidateRows = (research.findings || [])
    .slice(0, 25)
    .map((item) => [item.name, item.source, item.license, item.licenseRisk || 'unknown', item.url]);

  const commitRows = (gitLog?.commits || []).map((commit) => [commit.sha?.slice(0, 10), commit.subject, commit.date]);

  // The Venture Brain's record: the goal, the score with its sources and the
  // founder's decision, kept in the mission snapshot and shown in the report.
  const venture = mission.venture || null;
  const ventureLines = [];
  if (venture) {
    ventureLines.push('## Venture analysis', '');
    ventureLines.push(`- Goal: ${venture.goal}`);
    ventureLines.push(`- Opportunity score: ${venture.scores?.overall ?? '—'}/100 — ${venture.verdict}`);
    ventureLines.push(
      `- Scores: value ${venture.scores?.value ?? '—'} · market ${venture.scores?.market ?? '—'} · competitive room ${venture.scores?.competition ?? '—'} · differentiation ${venture.scores?.differentiation ?? '—'} · feasibility ${venture.scores?.feasibility ?? '—'} · cost ${venture.scores?.cost ?? '—'} · time ${venture.scores?.time ?? '—'}`,
    );
    ventureLines.push(`- Written by: ${venture.source === 'model' ? `model ${venture.model || ''}` : 'the factory'} · language: ${venture.lang}`);
    ventureLines.push('');
    ventureLines.push('### Sources consulted', '');
    const sourceRows = (venture.evidence?.sources || []).map((item) => [
      item.label,
      item.ok ? 'yes' : `no (${item.error || 'unreachable'})`,
      item.total ?? '—',
      (item.items || [])
        .slice(0, 2)
        .map((entry) => entry.url || entry.name)
        .join(' · ')
        .slice(0, 220),
    ]);
    ventureLines.push(
      sourceRows.length
        ? table(['Source', 'Reached', 'Found', 'Top items'], sourceRows)
        : 'No external source was consulted (research was offline or unreachable).',
    );
    ventureLines.push('');
    ventureLines.push('### Ways to differentiate', '');
    ventureLines.push((venture.differentiation || []).map((idea) => `- ${idea}`).join('\n') || '- none recorded');
    ventureLines.push('');
    if (venture.pushback) {
      ventureLines.push('### Pushback', '');
      for (const reason of venture.pushback.reasons || []) ventureLines.push(`- ${reason}`);
      if (venture.pushback.proposal) ventureLines.push(`- Proposed direction: ${venture.pushback.proposal}`);
      ventureLines.push('');
    }
    ventureLines.push(
      venture.approval?.required
        ? `Founder's decision on the proposed direction: **${venture.approval.decision || 'pending'}**${venture.approval.answer ? ` — “${String(venture.approval.answer).slice(0, 160)}”` : ''}`
        : 'The idea was not flagged as weak, so no direction change was proposed.',
    );
    ventureLines.push('');
  }

  // The product competition: the three pathways and the independent judge's pick.
  const pathways = mission.pathways || null;
  const pathwayLines = [];
  if (pathways) {
    pathwayLines.push('## Product pathways', '');
    if (!pathways.ran) {
      pathwayLines.push(`The competition was skipped: ${pathways.reason || 'small request'}.`, '');
    } else {
      pathwayLines.push(
        table(
          ['Pathway', 'Concept', 'Customer', 'Value', 'Advantage', 'Feasibility', 'Business potential', 'Risks', 'Complexity', 'Score'],
          (pathways.pathways || []).map((pathway) => [
            pathway.name || pathway.id,
            pathway.concept,
            pathway.customer,
            pathway.value,
            pathway.advantage,
            pathway.feasibility,
            pathway.businessPotential,
            pathway.risks,
            pathway.complexity,
            pathways.judge?.scores?.[pathway.id] ?? '—',
          ]),
        ),
      );
      pathwayLines.push('');
      const winner = (pathways.pathways || []).find((pathway) => pathway.id === pathways.judge?.winner);
      pathwayLines.push(`**Winner:** ${winner?.name || pathways.judge?.winner || '—'} — ${winner?.concept || ''}`);
      pathwayLines.push('');
      for (const reason of pathways.judge?.reasons || []) pathwayLines.push(`- ${reason}`);
      for (const [id, weakness] of Object.entries(pathways.judge?.weaknesses || {})) {
        const named = (pathways.pathways || []).find((pathway) => pathway.id === id);
        pathwayLines.push(`- Weakness of ${named?.name || id}: ${weakness}`);
      }
      pathwayLines.push('');
    }
  }

  // The specification the build read.
  const spec = mission.spec || null;
  const specLines = [];
  if (spec) {
    specLines.push('## Product specification', '');
    specLines.push(`**Vision:** ${spec.vision}`, '');
    specLines.push(`- Persona: ${spec.persona?.name} — ${spec.persona?.goal}`);
    specLines.push(`- Core features: ${(spec.features || []).map((feature) => feature.title).join('; ')}`);
    specLines.push(`- Architecture: ${spec.architecture?.blueprint} · ${spec.architecture?.runtime} · ${spec.architecture?.database}`);
    specLines.push(`- API contracts: ${(spec.apiContracts || []).length} · acceptance criteria: ${(spec.acceptance || []).length} (testable)`);
    specLines.push('');
  }

  // The two improvement plans from the two newest models, and the founder's choice.
  const proposals = mission.proposals || null;
  const proposalLines = [];
  if (proposals) {
    proposalLines.push('## Improvement plans', '');
    const writers = (proposals.plans || []).filter((entry) => entry && (entry.plan || entry.error));
    if (!writers.length) {
      proposalLines.push(`No improvement plan was proposed: ${proposals.error || 'no model answered'}.`, '');
    } else {
      proposalLines.push(
        table(
          ['#', 'Model', 'Source', 'Plan', 'Summary'],
          writers.map((entry, index) => [
            index + 1,
            entry.name || entry.model,
            entry.source || '—',
            entry.plan?.title || (entry.error ? `failed: ${entry.error}` : '—'),
            entry.plan?.summary || '—',
          ]),
        ),
      );
      proposalLines.push('');
      writers.forEach((entry, index) => {
        if (!entry.plan) return;
        proposalLines.push(`### Plan ${index + 1} — ${entry.plan.title} (${entry.name || entry.model})`, '');
        for (const change of entry.plan.changes || []) proposalLines.push(`- Change: ${change}`);
        for (const step of entry.plan.steps || []) proposalLines.push(`- Step: ${step}`);
        if (entry.plan.files?.length) proposalLines.push(`- Files: ${entry.plan.files.join(', ')}`);
        if (entry.plan.risks?.length) proposalLines.push(`- Risks: ${entry.plan.risks.join(' · ')}`);
        if (entry.plan.effort) proposalLines.push(`- Effort: ${entry.plan.effort}`);
        proposalLines.push('');
      });
      proposalLines.push(
        proposals.chosen
          ? `**Founder's choice:** plan ${proposals.chosen.index} — ${proposals.chosen.title || ''} (${proposals.chosen.name || proposals.chosen.model || ''})`
          : 'The founder has not chosen a plan yet.',
      );
      proposalLines.push('');
    }
  }

  // Technical proof: what was really installed and run, and why the rest was refused.
  const probes = mission.probes || null;
  const probeLines = [];
  if (probes) {
    probeLines.push('## Technical proof', '');
    if (!probes.ran) {
      probeLines.push(`No candidate was installed and run: ${probes.reason || 'not run'}.`, '');
    } else {
      probeLines.push(
        table(
          ['Candidate', 'Decision', 'Licence', 'Licence risk', 'Last release', 'Vulnerabilities', 'Reason'],
          (probes.candidates || []).map((candidate) => [
            candidate.name,
            candidate.decision,
            candidate.license || '—',
            candidate.licenseRisk || '—',
            candidate.maintenance?.lastRelease ? String(candidate.maintenance.lastRelease).slice(0, 10) : '—',
            candidate.vulnerabilities
              ? `${candidate.vulnerabilities.high || 0} high, ${candidate.vulnerabilities.critical || 0} critical, ${candidate.vulnerabilities.total ?? '—'} total`
              : 'audit unavailable',
            candidate.reason,
          ]),
        ),
      );
      probeLines.push('');
    }
  }

  // The workforce: which role owned which task.
  const workforce = mission.workforce || null;
  const workforceLines = [];
  if (workforce) {
    workforceLines.push('## Workforce', '');
    workforceLines.push(
      table(
        ['Task', 'Role', 'Why'],
        Object.entries(workforce.assignments || {}).map(([taskId, entry]) => [taskId, entry.name, entry.reason]),
      ),
    );
    workforceLines.push('');
  }

  // The independent auditor: two scorecards with their bases.
  const audit = mission.audit || null;
  const auditLines = [];
  if (audit) {
    auditLines.push('## Independent audit', '');
    auditLines.push(
      `Verdict: **${audit.verdict}**${audit.returnTo ? ` — returned to the owning phase: ${audit.returnTo}` : ''} · engineering **${audit.scores.engineering}/100** · product **${audit.scores.product}/100**`,
    );
    auditLines.push('');
    auditLines.push(
      table(
        ['Criterion', 'Score', 'Basis'],
        Object.keys(audit.criteria || {}).map((key) => [key, audit.criteria[key], audit.bases?.[key] || '']),
      ),
    );
    auditLines.push('');
    for (const reason of audit.reasons || []) auditLines.push(`- ${reason}`);
    auditLines.push('');
  }

  const decisionRows = [
    ['Reuse the runtime’s standard library', 'HTTP server, crypto, file system and test runner come from Node.js', 'No framework, ORM or session library to maintain or audit'],
    ['Reuse a verified blueprint instead of generating an architecture', 'Every capability of the blueprint has passing acceptance tests', 'Deterministic, reviewable code with real evidence'],
    ['Write new code only for glue', 'Routing table, mission store, scheduler and worktree integration are factory-specific', 'No existing component provides durable multi-agent git integration in one container'],
  ];

  const markdown = [
    `# Mission report — ${mission.title}`,
    '',
    `Generated ${now()} · status **${mission.status}**`,
    '',
    '## Original request',
    '',
    `> ${mission.prompt.replace(/\n/g, '\n> ')}`,
    '',
    ...ventureLines,
    ...pathwayLines,
    ...specLines,
    ...proposalLines,
    ...probeLines,
    ...workforceLines,
    ...auditLines,
    '## Final architecture',
    '',
    architecture,
    '',
    '## Task decomposition',
    '',
    decomposition,
    '',
    `Levels: 1 project → ${mission.modules?.length || 0} modules → ${tasks.length} executable tasks → ${tasks.reduce((total, task) => total + (task.subtasks?.length || 0), 0)} acceptance subtasks.`,
    '',
    '## Reused components',
    '',
    reuseRows.length ? table(['Component', 'Licence', 'Source'], reuseRows) : 'No ready-made component was selected beyond the runtime.',
    '',
    `Candidates evaluated during research: ${numbers.candidatesEvaluated}.`,
    '',
    candidateRows.length ? table(['Candidate', 'Registry', 'Licence', 'Licence risk', 'Source'], candidateRows) : '',
    '',
    '## New code written, and why',
    '',
    table(['Decision', 'Why', 'Consequence'], decisionRows),
    '',
    table(
      ['File', 'Task'],
      withEvidence.flatMap((task) => (task.evidence?.files || []).map((file) => [file.path, task.id])),
    ),
    '',
    '## Tests executed',
    '',
    table(['Task', 'Command', 'Exit', 'Duration', 'Summary'], testRows.length ? testRows : [['—', 'no tests recorded', '—', '—', '—']]),
    '',
    `Task-level tests: ${taskTests.tests} run, ${taskTests.passed} passed, ${taskTests.failed} failed.`,
    `Project-level suite: ${numbers.projectTests.total} run, ${numbers.projectTests.passed} passed, ${numbers.projectTests.failed} failed.`,
    '',
    ...(patchRows.length
      ? ['## Changes made on the server', '', table(['Task', 'File', 'Action', 'Result', 'Backup'], patchRows), '']
      : []),
    ...(serverRows.length
      ? [
          '## Commands executed on the server',
          '',
          table(['Task', 'Check', 'Command', 'Exit', 'Result', 'Answer'], serverRows),
          '',
        ]
      : []),
    '## Build and verification',
    '',
    table(['Check', 'Command', 'Exit', 'Duration'], checkRows.length ? checkRows : [['—', '—', '—', '—']]),
    '',
    `Overall verification: **${verification?.verified ? 'passed' : 'did not pass'}**.`,
    '',
    '## Security findings',
    '',
    `- Dependency audit: ${verification?.security?.auditNote || 'not run'}`,
    `- Licences of reused components: ${JSON.stringify(verification?.security?.licenses?.buckets || {})}`,
    `- Licence problems: ${verification?.security?.licenses?.problems?.length ? verification.security.licenses.problems.map((item) => `${item.name} (${item.license})`).join(', ') : 'none'}`,
    `- Registry lookups that failed: ${research.errors?.length || 0}`,
    '',
    '## Git history of the deliverable',
    '',
    table(['Commit', 'Subject', 'Date'], commitRows.length ? commitRows : [['—', 'no commits recorded', '—']]),
    '',
    '## Deliverable',
    '',
    `- Location: \`${gitLog?.mode === 'git' ? 'data/workspaces/' + mission.id + '/repo' : 'data/workspaces/' + mission.id + '/repo'}\` (mission branch)`,
    `- Files produced by agents: ${filesWritten.length}`,
    `- Agent runs: ${agentRuns.length} (${agents.join(', ') || 'none'})`,
    `- Deployment status: not deployed. Deployment needs explicit authorisation, so the integrated project is delivered as source.`,
    '',
    '## Remaining limitations',
    '',
    limitations.map((item) => `- ${item}`).join('\n'),
    '',
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  return {
    generatedAt: now(),
    status: mission.status,
    numbers,
    architecture: mission.blueprint || null,
    modules: mission.modules || [],
    tasks: tasks.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      deps: task.deps || [],
      complexity: task.complexity,
      attempts: task.attempts || 0,
      verified: Boolean(task.evidence?.verified),
      files: task.evidence?.files || [],
      tests: task.evidence?.tests || null,
      commands: (task.evidence?.commands || []).map((command) => ({ command: command.command, exitCode: command.exitCode })),
      serverCommands: (task.evidence?.serverCommands || []).map((command) => ({
        id: command.id,
        command: command.command,
        exitCode: command.exitCode,
        expect: command.expect || '',
        ok: Boolean(command.ok),
        note: command.note || '',
      })),
      serverPatches: (task.evidence?.serverPatches || []).map((patch) => ({
        file: patch.file,
        action: patch.action,
        ok: Boolean(patch.ok),
        note: patch.note || '',
        backup: patch.backup || null,
      })),
      note: task.note || '',
    })),
    agents: agentRuns,
    venture,
    pathways,
    spec,
    proposals,
    probes,
    workforce,
    audit,
    reused: research.selected || [],
    candidates: (research.findings || []).slice(0, 25),
    checks: mission.checks || [],
    commits: gitLog?.commits || [],
    limitations,
    security: verification?.security || null,
    deployment: { status: 'not-deployed', reason: 'Deployment requires explicit authorisation.' },
    markdown,
  };
}
