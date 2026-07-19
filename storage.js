// chrome.storage.local helpers. One record per video, key "v:<videoId>".
// Also maintains a synchronous localStorage mirror ("ytt:native:<videoId>")
// that page.js reads at document_start for native chapter injection.
(function () {
  'use strict';

  const KEY_PREFIX = 'v:';
  const MIRROR_PREFIX = 'ytt:native:';

  function storageKey(videoId) {
    return KEY_PREFIX + videoId;
  }

  function writeMirror(videoId, tracks) {
    try {
      localStorage.setItem(MIRROR_PREFIX + videoId, JSON.stringify(tracks));
    } catch (err) {
      /* quota/blocked — native injection just won't see this video */
    }
  }

  function removeMirror(videoId) {
    try {
      localStorage.removeItem(MIRROR_PREFIX + videoId);
    } catch (err) {
      /* ignore */
    }
  }

  async function getTracklist(videoId) {
    const key = storageKey(videoId);
    const found = await chrome.storage.local.get(key);
    const record = found[key];
    const tracks = record && Array.isArray(record.tracks) ? record.tracks : null;
    // Keep the mirror consistent with the source of truth
    if (tracks) writeMirror(videoId, tracks);
    else removeMirror(videoId);
    return tracks;
  }

  async function saveTracklist(videoId, tracks) {
    await chrome.storage.local.set({
      [storageKey(videoId)]: {
        version: 1,
        tracks,
        savedAt: new Date().toISOString(),
      },
    });
    writeMirror(videoId, tracks);
  }

  async function clearTracklist(videoId) {
    await chrome.storage.local.remove(storageKey(videoId));
    removeMirror(videoId);
  }

  const YTT = (globalThis.YTT = globalThis.YTT || {});
  YTT.getTracklist = getTracklist;
  YTT.saveTracklist = saveTracklist;
  YTT.clearTracklist = clearTracklist;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { getTracklist, saveTracklist, clearTracklist };
  }
})();
