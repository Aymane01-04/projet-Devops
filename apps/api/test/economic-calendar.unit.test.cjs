const { test } = require('node:test');
const assert = require('node:assert/strict');

test('economic-calendar types module exports runtime constants', () => {
  const types = require('../dist/modules/economic-calendar/types/economic-calendar.types.js');
  assert.deepEqual(types.ECONOMIC_EVENT_IMPACTS, ['LOW', 'MEDIUM', 'HIGH', 'UNKNOWN']);
  assert.deepEqual(types.ECONOMIC_EVENT_STATUSES, ['SCHEDULED', 'RELEASED', 'CANCELLED', 'UNKNOWN']);
  assert.deepEqual(types.ECONOMIC_CALENDAR_SYNC_TRIGGERS, ['STARTUP', 'SCHEDULED', 'MANUAL']);
  assert.deepEqual(types.ECONOMIC_CALENDAR_SYNC_STATUSES, ['RUNNING', 'SUCCESS', 'PARTIAL', 'SKIPPED', 'FAILED']);
  assert.ok(types.ECONOMIC_EVENT_REVISION_TYPES.includes('INGESTED'));
  assert.ok(types.ECONOMIC_EVENT_REVISION_TYPES.includes('REVISION'));
});
