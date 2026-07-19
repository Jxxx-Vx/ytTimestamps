// chrome.storage.local helpers. One record per video, key "v:<videoId>".
(function () {
  'use strict';

  const KEY_PREFIX = 'v:';

  function storageKey(videoId) {
    return KEY_PREFIX + videoId;
  }

  async function getTracklist(videoId) {
    const key = storageKey(videoId);
    const found = await chrome.storage.local.get(key);
    const record = found[key];
    return record && Array.isArray(record.tracks) ? record.tracks : null;
  }

  async function saveTracklist(videoId, tracks) {
    await chrome.storage.local.set({
      [storageKey(videoId)]: {
        version: 1,
        tracks,
        savedAt: new Date().toISOString(),
      },
    });
  }

  async function clearTracklist(videoId) {
    await chrome.storage.local.remove(storageKey(videoId));
  }

  const YTT = (globalThis.YTT = globalThis.YTT || {});
  YTT.getTracklist = getTracklist;
  YTT.saveTracklist = saveTracklist;
  YTT.clearTracklist = clearTracklist;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { getTracklist, saveTracklist, clearTracklist };
  }
})();
