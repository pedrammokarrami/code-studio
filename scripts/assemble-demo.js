import fsp from 'node:fs/promises';
import path from 'node:path';
import { CANDIDATE, CANDIDATES, assemble } from '../server/assembly/index.js';

/**
 * Runs the assembly of one pinned candidate and writes the evidence:
 *   node scripts/assemble-demo.js            the web application candidate
 *   node scripts/assemble-demo.js archify    the candidate with that id
 *
 * Evidence written to <EVIDENCE_DIR>:
 *   evidence.json      the candidate, stages, provenance, profile, preview
 *   commands/*.log     the exact command, exit code and output of every stage
 *   preview.log        the application's own output while it ran
 *   browser-report.json browser checks, console and network
 *   screenshots/       one screenshot per checked page
 * Exit code 0 only when every stage is PASS.
 */

const root = process.cwd();
const id = process.argv[2] || CANDIDATE.id;
const candidate = CANDIDATES.find((item) => item.id === id);
if (!candidate) {
  console.error(`Unknown candidate "${id}". The factory carries: ${CANDIDATES.map((item) => item.id).join(', ')}`);
  process.exit(1);
}
const workspace = path.join(root, 'data', 'assembly', candidate.id);
const evidenceDir = path.resolve(process.env.EVIDENCE_DIR || path.join(root, 'evidence'));
const port = Number(process.env.ASSEMBLY_PORT || 3100);

let evidence;
try {
  evidence = await assemble({ candidate, workspace, port, evidenceDir, log: (line) => console.log(line) });
} catch (error) {
  // An unexpected exception is still a failure with evidence, never a silent pass.
  evidence = {
    candidate: { id: candidate.id, kind: candidate.kind, url: candidate.url, commit: candidate.commit },
    status: 'FAIL',
    stages: [{ name: 'run', status: 'FAIL', reason: error.message }],
    commands: [],
    provenance: null,
    profile: null,
    preview: null,
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  };
  console.log(`[run] FAIL - unexpected error: ${error.stack || error.message}`);
}

await fsp.mkdir(path.join(evidenceDir, 'commands'), { recursive: true });
await fsp.writeFile(path.join(evidenceDir, 'evidence.json'), JSON.stringify(evidence, null, 2));
for (const [index, command] of evidence.commands.entries()) {
  const name = `${String(index + 1).padStart(2, '0')}-${command.stage}.log`;
  await fsp.writeFile(
    path.join(evidenceDir, 'commands', name),
    `$ ${command.command}\nexit ${command.exitCode}${command.timedOut ? ' (timed out)' : ''}\n\n${command.output}`,
  );
  // The job log is the evidence that survives even if the artifact cannot be fetched.
  if (command.exitCode !== 0) {
    const tail = String(command.output || '').split('\n').slice(-60).join('\n');
    console.log(`--- failing command: ${command.command}\n--- exit code: ${command.exitCode}${command.timedOut ? ' (timed out)' : ''}\n${tail}\n---`);
  }
}
if (evidence.preview) {
  await fsp.writeFile(path.join(evidenceDir, 'preview.log'), evidence.preview.output || '');
  console.log(`--- preview output (last lines) ---\n${String(evidence.preview.output || '').split('\n').slice(-40).join('\n')}`);
}
console.log(`assembly of ${candidate.id}: ${evidence.status}`);
process.exitCode = evidence.status === 'PASS' ? 0 : 1;
