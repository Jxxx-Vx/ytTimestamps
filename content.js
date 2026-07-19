// Orchestrator: per-video boot/teardown, driven by initial load and
// YouTube's SPA navigation event. Native chapters (injected by page.js from
// the localStorage mirror) own the seekbar and chapter title when they
// materialize; the v1 overlay renders as automatic fallback when they don't.
// A watchdog keeps watching: YouTube's deferred data updates can wipe the
// injected chapters after our first check, so detection must be continuous.
(function () {
  'use strict';

  const YTT = globalThis.YTT;
  const NAV_EVENT = 'yt-navigate-finish';
  const RELOAD_MSG = 'YTT_RELOAD_PLAYER';
  const NATIVE_ATTR = 'data-ytt-native';
  const WATCHDOG_INTERVAL_MS = 3000;

  let watchdogTimer = null;
  let mode = 'none'; // 'none' | 'panel' (native owns the player) | 'full' (overlay fallback)
  let nudgesLeft = 0;

  function currentVideoId() {
    if (location.pathname !== '/watch') return null;
    return new URLSearchParams(location.search).get('v');
  }

  // True only when OUR chapters render natively. The chapter-title element is
  // not enough by itself: YouTube's auto key-moments put "In this video" in
  // the same element, so the title must match one of the injected labels.
  function nativeChaptersActive(tracks) {
    const container = document.querySelector('#movie_player .ytp-chapters-container');
    if (container && container.children.length > 1) return true;
    const title = document.querySelector('#movie_player .ytp-chapter-title-content');
    if (!title) return false;
    const text = title.textContent.trim();
    if (!text) return false;
    if (text === 'Intro') return true; // our prepended intro chapter
    return tracks.some((track) => track.label === text);
  }

  // Ask page.js for an in-place player-data reload so injected chapters
  // appear (after import) or disappear (after clear) without a navigation.
  function requestPlayerReload(videoId) {
    const video = document.querySelector('#movie_player video');
    const startSeconds = video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
    window.postMessage({ type: RELOAD_MSG, videoId, startSeconds }, location.origin);
  }

  function stopWatchdog() {
    if (watchdogTimer) clearInterval(watchdogTimer);
    watchdogTimer = null;
    mode = 'none';
  }

  function renderFor(videoId, tracks, alreadyNudged) {
    // Panel immediately; the watchdog decides whether the player UI stays
    // native or needs the overlay.
    YTT.renderChapters(tracks, { onClear: () => onClear(videoId), playerUi: false });
    mode = 'panel';
    nudgesLeft = alreadyNudged ? 0 : 1;
    startWatchdog(videoId, tracks);
  }

  function startWatchdog(videoId, tracks) {
    if (watchdogTimer) clearInterval(watchdogTimer);
    watchdogTimer = setInterval(() => {
      if (currentVideoId() !== videoId) {
        stopWatchdog();
        return;
      }
      if (nativeChaptersActive(tracks)) {
        document.documentElement.setAttribute(NATIVE_ATTR, '');
        if (mode === 'full') {
          // Native (re)appeared — drop the overlay, keep the panel
          console.info('[YTT] native chapters returned — removing overlay for', videoId);
          YTT.renderChapters(tracks, { onClear: () => onClear(videoId), playerUi: false });
          mode = 'panel';
        }
        return;
      }
      document.documentElement.removeAttribute(NATIVE_ATTR);
      if (nudgesLeft > 0) {
        // Data may have bypassed the trap, or a deferred YouTube update wiped
        // it — one in-place reload routes it through the fetch patch.
        nudgesLeft--;
        console.info('[YTT] native chapters missing — nudging player reload for', videoId);
        requestPlayerReload(videoId);
        return;
      }
      if (mode !== 'full') {
        console.info('[YTT] native chapters missing — rendering overlay fallback for', videoId);
        YTT.renderChapters(tracks, { onClear: () => onClear(videoId), playerUi: true });
        mode = 'full';
      }
    }, WATCHDOG_INTERVAL_MS);
  }

  async function onClear(videoId) {
    await YTT.clearTracklist(videoId);
    YTT.teardownChapters();
    stopWatchdog();
    document.documentElement.removeAttribute(NATIVE_ATTR);
    requestPlayerReload(videoId); // drops the injected native chapters
  }

  async function boot() {
    YTT.teardownChapters();
    YTT.stopCommentWatcher();
    stopWatchdog();
    document.documentElement.removeAttribute(NATIVE_ATTR);

    const videoId = currentVideoId();
    if (!videoId) return; // not a watch page

    YTT.startCommentWatcher(async (tracks) => {
      await YTT.saveTracklist(videoId, tracks); // also writes the mirror
      requestPlayerReload(videoId); // player refetch picks up the mirror
      renderFor(videoId, tracks, true); // that reload was the one nudge
    });

    const saved = await YTT.getTracklist(videoId);
    // Guard: user may have navigated away while storage resolved
    if (saved && currentVideoId() === videoId) renderFor(videoId, saved);
  }

  window.addEventListener(NAV_EVENT, () => {
    boot();
  });
  boot();
})();
