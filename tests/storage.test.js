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

// Minimal localStorage stub for the native-chapters mirror
const mirror = new Map();
globalThis.localStorage = {
  getItem(key) {
    return mirror.has(key) ? mirror.get(key) : null;
  },
  setItem(key, value) {
    mirror.set(key, String(value));
  },
  removeItem(key) {
    mirror.delete(key);
  },
};

const { getTracklist, saveTracklist, clearTracklist } = require('../storage.js');

beforeEach(() => {
  backing.clear();
  mirror.clear();
});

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

test('save writes the localStorage mirror for native injection', async () => {
  const tracks = [{ t: 0, label: 'x' }, { t: 5, label: 'y' }];
  await saveTracklist('vid00000001', tracks);
  assert.equal(mirror.get('ytt:native:vid00000001'), JSON.stringify(tracks));
});

test('clear removes the mirror', async () => {
  await saveTracklist('vid00000001', [{ t: 0, label: 'x' }]);
  await clearTracklist('vid00000001');
  assert.equal(mirror.has('ytt:native:vid00000001'), false);
});

test('get re-syncs a missing mirror from chrome.storage', async () => {
  const tracks = [{ t: 0, label: 'x' }, { t: 9, label: 'z' }];
  backing.set('v:resync00', { version: 1, tracks, savedAt: 'x' });
  await getTracklist('resync00');
  assert.equal(mirror.get('ytt:native:resync00'), JSON.stringify(tracks));
});

test('get removes a stale mirror when chrome.storage has nothing', async () => {
  mirror.set('ytt:native:ghost000', '[]');
  await getTracklist('ghost000');
  assert.equal(mirror.has('ytt:native:ghost000'), false);
});
