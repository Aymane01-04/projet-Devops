const test = require('node:test');
const assert = require('node:assert/strict');

const { Logger } = require('@nestjs/common');
const { PredictionWorker } = require('../dist/modules/predictions/prediction.worker.js');

function setEnv(values) {
  const previous = new Map();
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, process.env[key]);
    if (value === undefined || value === null) delete process.env[key];
    else process.env[key] = String(value);
  }
  return () => {
    for (const [key, value] of previous.entries()) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

async function captureLog(fn) {
  const original = Logger.prototype.log;
  const messages = [];
  Logger.prototype.log = (message) => {
    messages.push(String(message));
  };
  try {
    return { value: await fn(), messages };
  } finally {
    Logger.prototype.log = original;
  }
}

function workerWith(generate, nowIso, options = {}) {
  return new PredictionWorker({ run: async () => {} }, { generate }, {
    enabled: true,
    now: () => new Date(nowIso),
    cutoffGraceSeconds: 0,
    catchupDays: 0,
    startupDelaySeconds: 0,
    pollIntervalSeconds: 300,
    ...options,
  });
}

function stubTimers() {
  const calls = { setTimeout: [], setInterval: [], clearTimeout: [], clearInterval: [] };
  let nextId = 1;
  const orig = {
    setTimeout: global.setTimeout,
    clearTimeout: global.clearTimeout,
    setInterval: global.setInterval,
    clearInterval: global.clearInterval,
  };
  global.setTimeout = (fn, ms, ...args) => {
    const id = nextId++;
    calls.setTimeout.push({ id, fn, ms, args });
    return id;
  };
  global.clearTimeout = (id) => {
    calls.clearTimeout.push(id);
  };
  global.setInterval = (fn, ms, ...args) => {
    const id = nextId++;
    calls.setInterval.push({ id, fn, ms, args });
    return id;
  };
  global.clearInterval = (id) => {
    calls.clearInterval.push(id);
  };
  return {
    calls,
    restore() {
      global.setTimeout = orig.setTimeout;
      global.clearTimeout = orig.clearTimeout;
      global.setInterval = orig.setInterval;
      global.clearInterval = orig.clearInterval;
    },
  };
}

test('disabled: no timers and no generation', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'false' });
  const timers = stubTimers();
  try {
    const calls = [];
    const worker = new PredictionWorker({ run: async () => { throw new Error('should not run'); } }, {
      generate: async (input) => { calls.push(input); return { predictions: [], outcomes: ['INSERTED'] }; },
    }, { now: () => new Date('2026-01-05T10:00:00.000Z') });
    await worker.onModuleInit();
    await worker.runCycle('SCHEDULED');
    assert.equal(calls.length, 0);
    assert.equal(timers.calls.setTimeout.length, 0);
    assert.equal(timers.calls.setInterval.length, 0);
    await worker.onModuleDestroy();
  } finally {
    timers.restore();
    restoreEnv();
  }
});

test('env validation/bounds are clamped', async () => {
  const restoreEnv = setEnv({
    PREDICTION_WORKER_ENABLED: 'true',
    PREDICTION_POLL_INTERVAL_SECONDS: '1', // clamp to 30
    PREDICTION_STARTUP_DELAY_SECONDS: '999', // clamp to 120
    PREDICTION_CUTOFF_GRACE_SECONDS: '99999', // clamp to 3600
    PREDICTION_CATCHUP_DAYS: '99', // clamp to 7
  });
  try {
    const worker = new PredictionWorker({ run: async () => {} }, { generate: async () => ({ predictions: [], outcomes: ['INSERTED'] }) }, {
      now: () => new Date('2026-01-05T10:00:00.000Z'),
    });
    const s = worker.getStatus();
    assert.equal(s.pollIntervalSeconds, 30);
    assert.equal(s.startupDelaySeconds, 120);
    assert.equal(s.cutoffGraceSeconds, 3600);
    assert.equal(s.catchupDays, 7);
    assert.equal(s.enabled, true);
  } finally {
    restoreEnv();
  }
});

test('startup delay and polling schedule + cleanup', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'true' });
  const timers = stubTimers();
  try {
    const worker = new PredictionWorker({ run: async () => {} }, { generate: async () => ({ predictions: [], outcomes: ['INSERTED'] }) }, {
      enabled: true,
      now: () => new Date('2026-01-05T10:00:00.000Z'),
      startupDelaySeconds: 10,
      pollIntervalSeconds: 300,
      cutoffGraceSeconds: 900,
      catchupDays: 1,
    });
    await worker.onModuleInit();
    assert.equal(timers.calls.setTimeout.length, 1);
    assert.equal(timers.calls.setTimeout[0].ms, 10000);
    assert.equal(timers.calls.setInterval.length, 1);
    assert.equal(timers.calls.setInterval[0].ms, 300000);
    await worker.onModuleDestroy();
    assert.deepEqual(timers.calls.clearTimeout, [timers.calls.setTimeout[0].id]);
    assert.deepEqual(timers.calls.clearInterval, [timers.calls.setInterval[0].id]);
  } finally {
    timers.restore();
    restoreEnv();
  }
});

test('grace period exact boundary', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'true' });
  try {
    const calls = [];
    const mk = (nowIso) => new PredictionWorker({ run: async () => {} }, {
      generate: async (input) => { calls.push({ nowIso, ...input }); return { predictions: [], outcomes: ['INSERTED'] }; },
    }, { enabled: true, now: () => new Date(nowIso), cutoffGraceSeconds: 900, catchupDays: 0, startupDelaySeconds: 0, pollIntervalSeconds: 300 });

    // ASIAN cutoff 00:00Z, eligible at 00:15:00Z
    await mk('2026-01-05T00:14:59.999Z').runCycle('SCHEDULED');
    assert.equal(calls.filter((c) => c.nowIso === '2026-01-05T00:14:59.999Z').length, 0);

    await mk('2026-01-05T00:15:00.000Z').runCycle('SCHEDULED');
    assert.ok(calls.some((c) => c.nowIso === '2026-01-05T00:15:00.000Z' && c.sessions[0] === 'ASIAN'));
  } finally {
    restoreEnv();
  }
});

test('weekends UTC ignored (Sat/Sun) including catchup', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'true' });
  try {
    const calls = [];
    const worker = new PredictionWorker({ run: async () => {} }, {
      generate: async (input) => { calls.push(input); return { predictions: [], outcomes: ['INSERTED'] }; },
    }, { enabled: true, now: () => new Date('2026-01-04T12:00:00.000Z'), cutoffGraceSeconds: 0, catchupDays: 1, startupDelaySeconds: 0, pollIntervalSeconds: 300 }); // Sun, catchup includes Sat
    const batch = await worker.runCycle('SCHEDULED');
    assert.equal(calls.length, 0);
    assert.ok(batch.details.length > 0);
    assert.ok(batch.details.every((d) => d.reason === 'weekend_utc'));
    assert.deepEqual(batch.referenceDates, ['2026-01-03', '2026-01-04']);
  } finally {
    restoreEnv();
  }
});

test('catchup limited to today and yesterday when catchupDays=1', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'true' });
  try {
    const refs = [];
    const worker = new PredictionWorker({ run: async () => {} }, {
      generate: async (input) => { refs.push(String(input.referenceDate)); return { predictions: [], outcomes: ['INSERTED'] }; },
    }, { enabled: true, now: () => new Date('2026-01-06T23:00:00.000Z'), cutoffGraceSeconds: 0, catchupDays: 1, startupDelaySeconds: 0, pollIntervalSeconds: 300 });
    const batch = await worker.runCycle('SCHEDULED');
    assert.deepEqual(batch.referenceDates, ['2026-01-05', '2026-01-06']);
    assert.ok(refs.every((r) => r === '2026-01-05' || r === '2026-01-06'));
  } finally {
    restoreEnv();
  }
});

test('inFlight prevents concurrent runCycle', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'true' });
  try {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let calls = 0;
    const worker = new PredictionWorker({ run: async () => {} }, {
      generate: async () => { calls += 1; await gate; return { predictions: [], outcomes: ['INSERTED'] }; },
    }, { enabled: true, now: () => new Date('2026-01-05T09:30:00.000Z'), cutoffGraceSeconds: 900, catchupDays: 0, startupDelaySeconds: 0, pollIntervalSeconds: 300 });
    const p1 = worker.runCycle('SCHEDULED');
    const p2 = worker.runCycle('SCHEDULED');
    release();
    const [b1, b2] = await Promise.all([p1, p2]);
    assert.equal(b1, b2);
    // only eligible sessions of one cycle should have been attempted
    assert.equal(calls, b1.generated);
  } finally {
    restoreEnv();
  }
});

test('graceful shutdown waits for active cycle', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'true' });
  const timers = stubTimers();
  try {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let finished = false;
    const worker = new PredictionWorker({ run: async () => {} }, {
      generate: async () => { await gate; finished = true; return { predictions: [], outcomes: ['INSERTED'] }; },
    }, { enabled: true, now: () => new Date('2026-01-05T09:30:00.000Z'), cutoffGraceSeconds: 900, catchupDays: 0, startupDelaySeconds: 0, pollIntervalSeconds: 300 });
    const p = worker.runCycle('SCHEDULED');
    const shutdown = worker.onModuleDestroy();
    assert.equal(finished, false);
    release();
    await Promise.all([p, shutdown]);
    assert.equal(finished, true);
  } finally {
    timers.restore();
    restoreEnv();
  }
});

test('error on one session does not block others and logs stay sanitized', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'true' });
  try {
    const calls = [];
    const worker = workerWith(async (input) => {
      calls.push(input.sessions[0]);
      if (input.sessions[0] === 'ASIAN') {
        throw new Error('apiKey=fake-secret https://example.com/boom');
      }
      return { predictions: [], outcomes: ['INSERTED'] };
    }, '2026-01-05T23:00:00.000Z');
    const { value: batch, messages } = await captureLog(() => worker.runCycle('SCHEDULED'));
    assert.deepEqual(calls, ['ASIAN', 'LONDON', 'NEW_YORK']);
    assert.equal(batch.inserted, 2);
    assert.equal(batch.reused, 0);
    assert.equal(batch.skipped, 0);
    assert.equal(batch.errors, 1);
    assert.equal(batch.processed, 3);
    assert.equal(batch.generated, 2);
    assert.equal(batch.details.find((d) => d.session === 'ASIAN').outcome, 'ERROR');
    assert.equal(batch.details.find((d) => d.session === 'ASIAN').error, 'generation_failed');
    assert.equal(batch.details.find((d) => d.session === 'LONDON').outcome, 'INSERTED');
    const joined = messages.join('\n');
    assert.equal(joined.includes('fake-secret'), false);
    assert.equal(joined.includes('https://'), false);
    assert.equal(joined.includes('Error:'), false);
    assert.ok(messages.some((m) => m.includes('"summary":"inserted=2 reused=0 skipped=0 errors=1 processed=3"')));
  } finally {
    restoreEnv();
  }
});

test('getStatus reflects config and lastBatch; no Gemini/AI dependency', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'true' });
  try {
    const worker = new PredictionWorker({ run: async () => {} }, { generate: async () => ({ predictions: [], outcomes: ['INSERTED'] }) }, {
      enabled: true,
      now: () => new Date('2026-01-05T10:00:00.000Z'),
      cutoffGraceSeconds: 900,
      catchupDays: 1,
      startupDelaySeconds: 10,
      pollIntervalSeconds: 300,
    });
    const before = worker.getStatus();
    assert.equal(before.enabled, true);
    assert.equal(before.pollIntervalSeconds, 300);
    assert.equal(before.startupDelaySeconds, 10);
    assert.equal(before.cutoffGraceSeconds, 900);
    assert.equal(before.catchupDays, 1);
    assert.equal(before.lastBatch, null);
    await worker.runCycle('SCHEDULED');
    const after = worker.getStatus();
    assert.ok(after.lastBatch);
    assert.equal(after.lastBatch.event, 'prediction.worker.batch');
  } finally {
    restoreEnv();
  }
});

test('batch reports three INSERTED outcomes', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'true' });
  try {
    const worker = workerWith(async () => ({ predictions: [], outcomes: ['INSERTED'] }), '2026-01-05T23:00:00.000Z');
    const { value: batch, messages } = await captureLog(() => worker.runCycle('SCHEDULED'));
    assert.equal(batch.inserted, 3);
    assert.equal(batch.reused, 0);
    assert.equal(batch.skipped, 0);
    assert.equal(batch.errors, 0);
    assert.equal(batch.processed, 3);
    assert.equal(batch.generated, 3);
    assert.deepEqual(batch.details.map((d) => d.outcome), ['INSERTED', 'INSERTED', 'INSERTED']);
    assert.ok(messages.some((m) => m.includes('"summary":"inserted=3 reused=0 skipped=0 errors=0 processed=3"')));
  } finally {
    restoreEnv();
  }
});

test('batch reports three REUSED outcomes', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'true' });
  try {
    const worker = workerWith(async () => ({ predictions: [], outcomes: ['REUSED'] }), '2026-01-05T23:00:00.000Z');
    const { value: batch, messages } = await captureLog(() => worker.runCycle('SCHEDULED'));
    assert.equal(batch.inserted, 0);
    assert.equal(batch.reused, 3);
    assert.equal(batch.skipped, 0);
    assert.equal(batch.errors, 0);
    assert.equal(batch.processed, 3);
    assert.equal(batch.generated, 3);
    assert.deepEqual(batch.details.map((d) => d.outcome), ['REUSED', 'REUSED', 'REUSED']);
    assert.ok(messages.some((m) => m.includes('"summary":"inserted=0 reused=3 skipped=0 errors=0 processed=3"')));
  } finally {
    restoreEnv();
  }
});

test('batch reports mixed INSERTED, REUSED and SKIPPED outcomes', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'true' });
  try {
    const worker = workerWith(async (input) => ({
      predictions: [],
      outcomes: [input.sessions[0] === 'ASIAN' ? 'INSERTED' : 'REUSED'],
    }), '2026-01-05T09:30:00.000Z', { cutoffGraceSeconds: 900 });
    const { value: batch, messages } = await captureLog(() => worker.runCycle('SCHEDULED'));
    assert.equal(batch.inserted, 1);
    assert.equal(batch.reused, 1);
    assert.equal(batch.skipped, 1);
    assert.equal(batch.errors, 0);
    assert.equal(batch.processed, 3);
    assert.equal(batch.generated, 2);
    assert.deepEqual(batch.details.map((d) => d.outcome), ['INSERTED', 'REUSED', 'SKIPPED']);
    assert.equal(batch.details[2].reason, 'cutoff_not_reached');
    assert.ok(messages.some((m) => m.includes('"summary":"inserted=1 reused=1 skipped=1 errors=0 processed=3"')));
  } finally {
    restoreEnv();
  }
});

test('missing persistence outcome is treated as ERROR without assuming insertion', async () => {
  const restoreEnv = setEnv({ PREDICTION_WORKER_ENABLED: 'true' });
  try {
    const worker = workerWith(async () => ({ predictions: [] }), '2026-01-05T23:00:00.000Z');
    const batch = await worker.runCycle('SCHEDULED');
    assert.equal(batch.inserted, 0);
    assert.equal(batch.reused, 0);
    assert.equal(batch.errors, 3);
    assert.equal(batch.generated, 0);
    assert.ok(batch.details.every((d) => d.outcome === 'ERROR' && d.error === 'outcome_unavailable'));
  } finally {
    restoreEnv();
  }
});
