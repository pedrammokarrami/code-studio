import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { isImportantRequest, pathwayBrief, pathwayMessages, runPathways } from '../server/pathways.js';

const TASK_PROMPT = 'Build a task tracker with sign-in and a weekly report for a small studio team';

function crowdedVenture() {
  return {
    lang: 'en',
    goal: 'A task tracker for small teams.',
    scores: { value: 78, market: 100, competition: 0, differentiation: 12, feasibility: 94, cost: 84, time: 81, overall: 60 },
    differentiation: ['One view for today only', 'Passwordless sign-in for small teams'],
    facts: { github: { top: { name: 'acme/tasks', stars: 2400 } } },
  };
}

function strongVenture() {
  return {
    lang: 'en',
    goal: 'A task tracker for small teams.',
    scores: { value: 77, market: 53, competition: 90, differentiation: 58, feasibility: 88, cost: 64, time: 56, overall: 69 },
    differentiation: ['One view for today only', 'Passwordless sign-in for small teams'],
    facts: { github: { top: null } },
  };
}

async function stubProvider() {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    seen.push(body);
    const system = String(body.messages?.[0]?.content || '');
    let content = '{}';
    if (system.includes('product pathways step')) {
      content = JSON.stringify({
        pathways: [
          {
            id: 'alpha',
            concept: 'Model alpha concept',
            customer: 'Model alpha customer',
            value: 'Model alpha value',
            advantage: 'Model alpha advantage',
            feasibility: 'high',
            businessPotential: 'medium',
            risks: 'Model alpha risk',
            complexity: 'low',
          },
          {
            id: 'beta',
            concept: 'Model beta concept',
            customer: 'Model beta customer',
            value: 'Model beta value',
            advantage: 'Model beta advantage',
            feasibility: 'medium',
            businessPotential: 'high',
            risks: 'Model beta risk',
            complexity: 'high',
          },
          {
            id: 'gamma',
            concept: 'Model gamma concept',
            customer: 'Model gamma customer',
            value: 'Model gamma value',
            advantage: 'Model gamma advantage',
            feasibility: 'high',
            businessPotential: 'medium',
            risks: 'Model gamma risk',
            complexity: 'low',
          },
        ],
      });
    } else if (system.includes('independent judge')) {
      content = JSON.stringify({
        winner: 'gamma',
        reasons: ['Model reason one', 'Model reason two'],
        weaknesses: { alpha: 'Model weakness alpha', beta: 'Model weakness beta', gamma: 'Model weakness gamma' },
      });
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    provider: { baseUrl: `http://127.0.0.1:${port}/v1`, model: 'stub-model', apiKey: 'test-key' },
    seen,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('a small request skips the competition, an application does not', async () => {
  assert.equal(isImportantRequest({ prompt: 'یک سایت ورزشی بساز' }), false);
  assert.equal(isImportantRequest({ prompt: TASK_PROMPT }), true);
  assert.equal(isImportantRequest({ prompt: 'Build a workout log with sets and reps' }), true);

  const skipped = await runPathways({ prompt: 'یک سایت ورزشی بساز' });
  assert.equal(skipped.ran, false);
  assert.match(skipped.reason, /small request/);
  assert.equal(skipped.pathways, undefined);
  assert.deepEqual(pathwayMessages(skipped), []);
  assert.equal(pathwayBrief({ pathways: skipped }), '');
});

test('an important request gets three pathways with every field and one judged choice', async () => {
  const outcome = await runPathways({ prompt: TASK_PROMPT, venture: crowdedVenture() });
  assert.equal(outcome.ran, true);
  assert.equal(outcome.lang, 'en');
  assert.deepEqual(outcome.pathways.map((pathway) => pathway.id), ['alpha', 'beta', 'gamma']);
  assert.equal(outcome.pathways[0].name, 'ALPHA — proven innovation');
  for (const pathway of outcome.pathways) {
    for (const key of ['concept', 'customer', 'value', 'advantage', 'risks']) {
      assert.ok(typeof pathway[key] === 'string' && pathway[key].length > 4, `${pathway.id}.${key} is missing`);
    }
    assert.ok(['high', 'medium', 'low'].includes(pathway.feasibility), `${pathway.id} feasibility`);
    assert.ok(['high', 'medium', 'low'].includes(pathway.businessPotential), `${pathway.id} business potential`);
    assert.ok(['low', 'medium', 'high'].includes(pathway.complexity), `${pathway.id} complexity`);
  }

  // A crowded market: the radical pathway with the strongest advantage wins.
  assert.equal(outcome.judge.winner, 'beta');
  assert.ok(outcome.judge.reasons.length >= 2);
  assert.match(outcome.judge.reasons[0], /ALPHA|BETA|GAMMA/);
  for (const id of ['alpha', 'beta', 'gamma']) {
    assert.ok(typeof outcome.judge.weaknesses[id] === 'string' && outcome.judge.weaknesses[id].length > 4, `weakness of ${id}`);
  }

  // The chat hears the three pathways, the winner and the weaknesses of the others.
  const [message] = pathwayMessages(outcome);
  assert.match(message, /three independent product pathways/);
  assert.match(message, /independent judge picked/);
  assert.match(message, /Weaknesses of the other two/);
  assert.match(message, /BETA — radical innovation/);

  // Planning reads the winning pathway.
  const brief = pathwayBrief({ pathways: outcome });
  assert.match(brief, /Product pathway chosen by the independent judge/);
  assert.match(brief, /BETA/);
  assert.ok(brief.includes(outcome.pathways[1].concept));
});

test('a strong idea with room to stand apart picks the proven path', async () => {
  const outcome = await runPathways({ prompt: TASK_PROMPT, venture: strongVenture() });
  assert.equal(outcome.ran, true);
  assert.equal(outcome.judge.winner, 'alpha');
  assert.ok(outcome.judge.scores.alpha > outcome.judge.scores.beta);
});

test('the founder’s language carries into the pathways and the judge', async () => {
  const outcome = await runPathways({
    prompt: 'یک برنامهٔ مدیریت کار برای تیم کوچک با ورود حساب کاربری بساز',
    venture: { ...crowdedVenture(), lang: 'fa' },
  });
  assert.equal(outcome.lang, 'fa');
  assert.equal(outcome.pathways[0].name, 'ALPHA — اثبات‌شده');
  assert.match(outcome.pathways[1].concept, /تجربهٔ تازه/);
  const [message] = pathwayMessages(outcome);
  assert.match(message, /سه مسیر محصول/);
  assert.match(message, /ضعف‌های دو مسیر دیگر/);
});

test('a model writes the pathways and a separate call judges them, hearing only the pathways', async (t) => {
  const stub = await stubProvider();
  t.after(() => stub.close());
  const outcome = await runPathways({ prompt: TASK_PROMPT }, { provider: stub.provider });
  assert.equal(outcome.ran, true);
  assert.equal(outcome.source, 'model');
  assert.equal(outcome.pathways[0].concept, 'Model alpha concept');
  assert.equal(outcome.pathways[0].name, 'ALPHA — proven innovation');
  assert.equal(outcome.pathways[2].concept, 'Model gamma concept');

  // Two separate calls: the pathways step, then the independent judge.
  assert.equal(stub.seen.length, 2);
  const judgeCall = stub.seen[1];
  assert.match(String(judgeCall.messages?.[0]?.content || ''), /independent judge/);
  assert.ok(!JSON.stringify(judgeCall.messages).includes('Venture check'), 'the judge was shown the venture notes');

  assert.equal(outcome.judge.source, 'model');
  assert.equal(outcome.judge.winner, 'gamma');
  assert.deepEqual(outcome.judge.reasons, ['Model reason one', 'Model reason two']);
  assert.equal(outcome.judge.weaknesses.alpha, 'Model weakness alpha');
});
