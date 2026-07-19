'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildChapters, spliceChapters } = require('../page.js');

function markersMapOf(response) {
  return response.playerOverlays.playerOverlayRenderer.decoratedPlayerBarRenderer
    .decoratedPlayerBarRenderer.playerBar.multiMarkersPlayerBarRenderer.markersMap;
}

test('buildChapters converts tracks to chapterRenderers in millis', () => {
  const chapters = buildChapters([{ t: 0, label: 'A' }, { t: 316, label: 'B' }]);
  assert.deepEqual(chapters, [
    { chapterRenderer: { title: { simpleText: 'A' }, timeRangeStartMillis: 0 } },
    { chapterRenderer: { title: { simpleText: 'B' }, timeRangeStartMillis: 316000 } },
  ]);
});

test('buildChapters prepends an Intro chapter when the first track starts after 0', () => {
  const chapters = buildChapters([{ t: 220, label: 'A' }, { t: 316, label: 'B' }]);
  assert.equal(chapters.length, 3);
  assert.deepEqual(chapters[0].chapterRenderer, {
    title: { simpleText: 'Intro' },
    timeRangeStartMillis: 0,
  });
  assert.equal(chapters[1].chapterRenderer.timeRangeStartMillis, 220000);
});

test('spliceChapters builds the full markersMap path on an empty response', () => {
  const response = {};
  assert.equal(spliceChapters(response, [{ t: 0, label: 'A' }, { t: 10, label: 'B' }]), true);
  const markersMap = markersMapOf(response);
  assert.equal(markersMap.length, 1);
  assert.equal(markersMap[0].key, 'DESCRIPTION_CHAPTERS');
  assert.equal(markersMap[0].value.chapters.length, 2);
});

test('spliceChapters replaces uploader/auto chapters and keeps the heatmap', () => {
  const response = {
    playerOverlays: {
      playerOverlayRenderer: {
        decoratedPlayerBarRenderer: {
          decoratedPlayerBarRenderer: {
            playerBar: {
              multiMarkersPlayerBarRenderer: {
                markersMap: [
                  { key: 'DESCRIPTION_CHAPTERS', value: { chapters: [] } },
                  { key: 'AUTO_CHAPTERS', value: { chapters: [] } },
                  { key: 'HEATSEEKER', value: { heatMarkers: [] } },
                ],
              },
            },
          },
        },
      },
    },
  };
  assert.equal(spliceChapters(response, [{ t: 0, label: 'A' }, { t: 5, label: 'B' }]), true);
  assert.deepEqual(markersMapOf(response).map((m) => m.key), ['HEATSEEKER', 'DESCRIPTION_CHAPTERS']);
});

test('spliceChapters refuses bad input', () => {
  assert.equal(spliceChapters(null, [{ t: 0, label: 'A' }, { t: 5, label: 'B' }]), false);
  assert.equal(spliceChapters({}, [{ t: 0, label: 'only one' }]), false);
  assert.equal(spliceChapters({}, null), false);
});
