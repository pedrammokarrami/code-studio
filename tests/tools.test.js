import assert from 'node:assert/strict';
import test from 'node:test';
import { TOOLS, runTool, toolCatalogue } from '../server/tools.js';

test('the catalogue lists every Replica tool the project carries', async () => {
  const catalogue = await toolCatalogue();
  assert.equal(catalogue.directory, 'tools/replica');
  assert.deepEqual(
    catalogue.tools.map((tool) => tool.id),
    TOOLS.map((tool) => tool.id),
  );
  for (const tool of catalogue.tools) {
    assert.match(tool.script, /^tools\/replica\/\w+\.py$/);
    assert.ok(tool.summary.length > 10, `${tool.id} needs a summary`);
    assert.match(tool.usage, /\S/);
  }
});

test('an unknown tool is refused and no command is built', async () => {
  const result = await runTool({ id: 'rm-rf', args: ['/'] });
  assert.equal(result.kind, 'invalid');
  assert.equal(result.ok, false);
  assert.match(result.error, /Known tools/);
  assert.equal(result.command, undefined);
});

test('an argument cannot climb out of the project or name an absolute path', async () => {
  const climbing = await runTool({ id: 'sweep', args: ['../../etc/passwd'] });
  assert.equal(climbing.kind, 'invalid');
  assert.match(climbing.error, /climb out/);

  const absolute = await runTool({ id: 'sweep', args: ['/etc/passwd'] });
  assert.equal(absolute.kind, 'invalid');
  assert.match(absolute.error, /inside the project/);

  // A whole command line in one argument is not an argument list.
  const commandLine = await runTool({ id: 'sweep', args: '. --avoid Calendly' });
  assert.equal(commandLine.kind, 'invalid');
  assert.match(commandLine.error, /list of strings/);

  const tooMany = await runTool({ id: 'contrast', args: Array.from({ length: 40 }, () => 'x') });
  assert.equal(tooMany.kind, 'invalid');
});

test('contrast answers for two hex colours, or says why it cannot run', async () => {
  const result = await runTool({ id: 'contrast', args: ['#ffffff', '#000000', '--json'] });
  if (result.kind === 'blocked') {
    // The container image has to carry python3; the message says so.
    assert.match(result.error, /python3/);
    return;
  }
  assert.equal(result.ok, true, result.output);
  assert.equal(result.exitCode, 0);
  assert.match(result.command, /tools\/replica\/contrast\.py/);
  // White on black is the maximum ratio, so the tool really ran.
  assert.match(result.output, /"ratio": 21\.0/);
});

test('a tool that fails keeps its own exit code as evidence', async () => {
  const result = await runTool({ id: 'contrast', args: ['#ffffff', '#ffffff', '--json'] });
  if (result.kind === 'blocked') return;
  assert.equal(result.kind, 'failed');
  assert.equal(result.ok, false);
  assert.equal(result.exitCode, 1);
});
