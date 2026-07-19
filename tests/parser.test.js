'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseTracklist } = require('../parser.js');

test('parses m:ss lines with timestamp first', () => {
  const tracks = parseTracklist('0:00 Intro\n3:45 Artist – Song A\n12:30 Song B');
  assert.deepEqual(tracks, [
    { t: 0, label: 'Intro' },
    { t: 225, label: 'Artist – Song A' },
    { t: 750, label: 'Song B' },
  ]);
});

test('parses h:mm:ss', () => {
  const tracks = parseTracklist('1:00:00 Deep Cut\n1:23:45 Closer');
  assert.deepEqual(tracks, [
    { t: 3600, label: 'Deep Cut' },
    { t: 5025, label: 'Closer' },
  ]);
});

test('timestamp at end of line', () => {
  const tracks = parseTracklist('Artist – Song A 3:45\nArtist – Song B 8:12');
  assert.deepEqual(tracks, [
    { t: 225, label: 'Artist – Song A' },
    { t: 492, label: 'Artist – Song B' },
  ]);
});

test('numbered list prefixes are stripped', () => {
  const tracks = parseTracklist('1. 0:00 Intro\n2) 3:45 Song A\n03 - 8:12 Song B');
  assert.deepEqual(tracks.map((x) => x.label), ['Intro', 'Song A', 'Song B']);
});

test('separator junk around labels is stripped', () => {
  const tracks = parseTracklist('[0:00] - Intro -\n(3:45) | Song A |');
  assert.deepEqual(tracks.map((x) => x.label), ['Intro', 'Song A']);
});

test('parens inside labels survive', () => {
  const tracks = parseTracklist('0:00 Song (feat. X)\n3:45 Other (VIP Mix)');
  assert.deepEqual(tracks.map((x) => x.label), ['Song (feat. X)', 'Other (VIP Mix)']);
});

test('labels that start with brackets or parens survive', () => {
  const tracks = parseTracklist('0:00 (Intro)\n3:45 [Live] Song');
  assert.deepEqual(tracks.map((x) => x.label), ['(Intro)', '[Live] Song']);
});

test('brackets wrapping the timestamp are stripped with it', () => {
  const tracks = parseTracklist('[0:00] Intro\n(3:45) Song A');
  assert.deepEqual(tracks.map((x) => x.label), ['Intro', 'Song A']);
});

test('character glued to a line-final timestamp is not eaten', () => {
  const tracks = parseTracklist('Song (Live)3:45\n0:00 Intro');
  assert.deepEqual(tracks.map((x) => x.label), ['Intro', 'Song (Live)']);
});

test('time ranges use the start time and drop the end time', () => {
  const tracks = parseTracklist('3:45 - 5:00 Song A\n5:00 – 7:30 Song B');
  assert.deepEqual(tracks, [
    { t: 225, label: 'Song A' },
    { t: 300, label: 'Song B' },
  ]);
});

test('rejects impossible times', () => {
  assert.deepEqual(parseTracklist('3:75 Not a time\n0:99 Nope'), []);
});

test('ignores digit runs that are not timestamps', () => {
  assert.deepEqual(parseTracklist('see 12:345 and 1234:56'), []);
});

test('sorts by time and dedupes same-time entries', () => {
  const tracks = parseTracklist('8:12 Later\n0:00 First\n0:00 Duplicate');
  assert.deepEqual(tracks, [
    { t: 0, label: 'First' },
    { t: 492, label: 'Later' },
  ]);
});

test('timestamp-only line gets (untitled) label', () => {
  const tracks = parseTracklist('0:00\n3:45 Song');
  assert.deepEqual(tracks[0], { t: 0, label: '(untitled)' });
});

test('prose with one incidental timestamp yields a single entry (callers require >= 2)', () => {
  const tracks = parseTracklist('the drop at 3:45 is insane, best part of the set');
  assert.equal(tracks.length, 1);
});

test('empty and null-ish input returns empty array', () => {
  assert.deepEqual(parseTracklist(''), []);
  assert.deepEqual(parseTracklist(null), []);
  assert.deepEqual(parseTracklist(undefined), []);
});

test('handles CRLF line endings', () => {
  const tracks = parseTracklist('0:00 Intro\r\n3:45 Song A');
  assert.equal(tracks.length, 2);
});

test('attaches to globalThis.YTT with the same function', () => {
  assert.equal(globalThis.YTT.parseTracklist, parseTracklist);
});
