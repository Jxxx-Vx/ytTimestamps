'use strict';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

// Minimal promise-based chrome.storage.local stub (MV3 shape, string-key usage).
// Must exist before storage.js is required.
const backing = new Map();
globalThis.chrome = {
  storage: {
    local: {
      async get(key) {
        const out = {};
        if (backing.has(key)) out[key] = backing.get(key);
        return out;
      },
      async set(items) {
        for (const [k, v] of Object.entries(items)) backing.set(k, v);
      },
      async remove(key) {
        backing.delete(key);
      },
    },
  },
};

const { getTracklist, saveTracklist, clearTracklist } = require('../storage.js');

beforeEach(() => backing.clear());

test('returns null for unknown video', async () => {
  assert.equal(await getTracklist('abc123'), null);
});

test('round-trips a tracklist keyed by video id', async () => {
  const tracks = [{ t: 0, label: 'Intro' }, { t: 225, label: 'Song A' }];
  await saveTracklist('abc123', tracks);
  assert.deepEqual(await getTracklist('abc123'), tracks);
  assert.equal(await getTracklist('other00'), null);
});

test('save wraps tracks in a versioned record under "v:" key', async () => {
  await saveTracklist('abc123', [{ t: 0, label: 'Intro' }]);
  const record = backing.get('v:abc123');
  assert.equal(record.version, 1);
  assert.ok(record.savedAt);
  assert.ok(Array.isArray(record.tracks));
});

test('clear removes only that video', async () => {
  await saveTracklist('a', [{ t: 0, label: 'x' }]);
  await saveTracklist('b', [{ t: 1, label: 'y' }]);
  await clearTracklist('a');
  assert.equal(await getTracklist('a'), null);
  assert.deepEqual(await getTracklist('b'), [{ t: 1, label: 'y' }]);
});

test('malformed stored record yields null', async () => {
  backing.set('v:bad', { nope: true });
  assert.equal(await getTracklist('bad'), null);
});
