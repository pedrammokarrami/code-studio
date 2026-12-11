import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Store } from '../server/store.js';

async function withStore(run) {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'factory-store-'));
  try {
    const store = new Store({ dataDir });
    await store.init();
    await run(store, dataDir);
  } finally {
    await fsp.rm(dataDir, { recursive: true, force: true });
  }
}

test('a mission survives a store restart', async () => {
  await withStore(async (store, dataDir) => {
    const mission = store.createMission({
      prompt: 'Build a task manager',
      title: 'TaskFlow',
      settings: { concurrency: 2, maxRetries: 1, agentDriver: 'auto' },
    });
    store.addMessage(mission, 'user', 'Build a task manager');
    mission.tasks = {
      'T-a': { id: 'T-a', title: 'A', deps: [], status: 'PLANNED' },
    };
    await store.save(mission);

    const reopened = new Store({ dataDir });
    const count = await reopened.init();
    assert.equal(count, 1);
    const loaded = reopened.get(mission.id);
    assert.equal(loaded.title, 'TaskFlow');
    assert.equal(loaded.chat.length, 1);
    assert.equal(loaded.tasks['T-a'].status, 'PLANNED');
    assert.equal(reopened.list().length, 1);
  });
});

test('in-flight tasks are re-queued and the mission pauses on restart', async () => {
  await withStore(async (store) => {
    const mission = store.createMission({
      prompt: 'Build something',
      title: 'Something',
      settings: { concurrency: 1, maxRetries: 1, agentDriver: 'auto' },
    });
    mission.status = 'EXECUTING';
    mission.tasks = {
      'T-a': { id: 'T-a', status: 'RUNNING', lease: { at: 'then' } },
      'T-b': { id: 'T-b', status: 'COMPLETED' },
    };
    await store.save(mission);

    const recovered = store.recoverInFlight();
    assert.equal(recovered.length, 1);
    assert.equal(mission.tasks['T-a'].status, 'RETRYING');
    assert.equal(mission.tasks['T-a'].lease, null);
    assert.equal(mission.tasks['T-b'].status, 'COMPLETED');
    assert.equal(mission.status, 'PAUSED');
  });
});

test('events are appended and replayed', async () => {
  await withStore(async (store) => {
    const mission = store.createMission({
      prompt: 'Build something',
      title: 'Something',
      settings: { concurrency: 1, maxRetries: 0, agentDriver: 'auto' },
    });
    store.emit(mission.id, { type: 'phase', phase: 'plan' });
    store.emit(mission.id, { type: 'task', task: { id: 'T-a' } });
    await new Promise((resolve) => setTimeout(resolve, 80));
    const events = await store.readEvents(mission.id);
    assert.equal(events.length, 2);
    assert.equal(events[0].type, 'phase');
  });
});

test('the provider key is write-only through settings', async () => {
  await withStore(async (store) => {
    const saved = await store.saveSettings({
      concurrency: 4,
      provider: { label: 'endpoint', baseUrl: 'https://example.test/v1', model: 'demo', apiKey: 'secret-value' },
    });
    const publicView = store.publicSettings(saved);
    assert.equal(publicView.provider.hasApiKey, true);
    assert.equal(JSON.stringify(publicView).includes('secret-value'), false);
    assert.equal(publicView.concurrency, 4);

    const kept = await store.saveSettings({ provider: { baseUrl: 'https://example.test/v1', model: 'demo2', apiKey: '' } });
    assert.equal(kept.provider.apiKey, 'secret-value');
    assert.equal(kept.provider.model, 'demo2');
  });
});
