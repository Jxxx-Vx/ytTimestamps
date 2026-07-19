// Orchestrator: per-video boot/teardown, driven by initial load and
// YouTube's SPA navigation event.
(function () {
  'use strict';

  const YTT = globalThis.YTT;
  const NAV_EVENT = 'yt-navigate-finish';

  function currentVideoId() {
    if (location.pathname !== '/watch') return null;
    return new URLSearchParams(location.search).get('v');
  }

  function renderFor(videoId, tracks) {
    YTT.renderChapters(tracks, {
      onClear: async () => {
        await YTT.clearTracklist(videoId);
        YTT.teardownChapters();
      },
    });
  }

  async function boot() {
    YTT.teardownChapters();
    YTT.stopCommentWatcher();

    const videoId = currentVideoId();
    if (!videoId) return; // not a watch page

    YTT.startCommentWatcher(async (tracks) => {
      await YTT.saveTracklist(videoId, tracks);
      renderFor(videoId, tracks);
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
