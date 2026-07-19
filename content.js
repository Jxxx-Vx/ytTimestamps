// Orchestrator: per-video boot/teardown, driven by initial load and
// YouTube's SPA navigation event. Native chapters (injected by page.js from
// the localStorage mirror) own the seekbar and chapter title when they
// materialize; the v1 overlay renders as automatic fallback when they don't.
(function () {
  'use strict';

  const YTT = globalThis.YTT;
  const NAV_EVENT = 'yt-navigate-finish';
  const RELOAD_MSG = 'YTT_RELOAD_PLAYER';
  const NATIVE_ATTR = 'data-ytt-native';
  const NATIVE_CHECK_DELAY_MS = 2500;

  let nativeCheckTimer = null;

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

  function cancelNativeCheck() {
    if (nativeCheckTimer) clearTimeout(nativeCheckTimer);
    nativeCheckTimer = null;
  }

  function renderFor(videoId, tracks, alreadyNudged) {
    // Panel immediately; seekbar/title stay native unless the check fails
    YTT.renderChapters(tracks, { onClear: () => onClear(videoId), playerUi: false });
    scheduleNativeCheck(videoId, tracks, !!alreadyNudged);
  }

  function scheduleNativeCheck(videoId, tracks, alreadyNudged) {
    cancelNativeCheck();
    nativeCheckTimer = setTimeout(() => {
      nativeCheckTimer = null;
      if (currentVideoId() !== videoId) return;
      if (nativeChaptersActive(tracks)) {
        console.info('[YTT] native chapters active for', videoId);
        document.documentElement.setAttribute(NATIVE_ATTR, '');
        return;
      }
      if (!alreadyNudged) {
        // Boot data may have bypassed the document_start trap — one in-place
        // reload routes it through the fetch patch, then re-check.
        console.info('[YTT] native chapters not detected — nudging player reload for', videoId);
        requestPlayerReload(videoId);
        scheduleNativeCheck(videoId, tracks, true);
        return;
      }
      // Injection didn't take (YouTube change?) — fall back to the overlay
      console.info('[YTT] native injection failed — rendering overlay fallback for', videoId);
      document.documentElement.removeAttribute(NATIVE_ATTR);
      YTT.renderChapters(tracks, { onClear: () => onClear(videoId), playerUi: true });
    }, NATIVE_CHECK_DELAY_MS);
  }

  async function onClear(videoId) {
    await YTT.clearTracklist(videoId);
    YTT.teardownChapters();
    cancelNativeCheck();
    document.documentElement.removeAttribute(NATIVE_ATTR);
    requestPlayerReload(videoId); // drops the injected native chapters
  }

  async function boot() {
    YTT.teardownChapters();
    YTT.stopCommentWatcher();
    cancelNativeCheck();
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
