// Runs in the page (MAIN) world at document_start. Splices saved tracklists
// into YouTube's player data so YouTube itself renders native chapters
// (segmented bar, hover zoom, chapter title). Reads tracklist mirrors
// synchronously from localStorage — written by storage.js in the isolated
// world; chrome.* APIs are NOT available here.
(function () {
  'use strict';

  const MIRROR_PREFIX = 'ytt:native:';
  const RELOAD_MSG = 'YTT_RELOAD_PLAYER';

  // tracks [{t, label}] → chapterRenderer list. YouTube requires chapters to
  // start at 0:00, so an Intro chapter is prepended when the first track
  // starts later.
  function buildChapters(tracks) {
    const chapters = tracks.map((track) => ({
      chapterRenderer: {
        title: { simpleText: track.label },
        timeRangeStartMillis: Math.round(track.t * 1000),
      },
    }));
    if (chapters.length && chapters[0].chapterRenderer.timeRangeStartMillis > 0) {
      chapters.unshift({
        chapterRenderer: { title: { simpleText: 'Intro' }, timeRangeStartMillis: 0 },
      });
    }
    return chapters;
  }

  // Splice chapters into a player response, creating missing levels. Our
  // chapters replace uploader chapters and auto "key moments"; the heatmap
  // (HEATSEEKER) is kept. Mutates response; returns true if changed.
  function spliceChapters(response, tracks) {
    if (!response || !Array.isArray(tracks) || tracks.length < 2) return false;
    const overlays = (response.playerOverlays = response.playerOverlays || {});
    const overlayRenderer = (overlays.playerOverlayRenderer = overlays.playerOverlayRenderer || {});
    const outerBar = (overlayRenderer.decoratedPlayerBarRenderer =
      overlayRenderer.decoratedPlayerBarRenderer || {});
    const innerBar = (outerBar.decoratedPlayerBarRenderer =
      outerBar.decoratedPlayerBarRenderer || {});
    const playerBar = (innerBar.playerBar = innerBar.playerBar || {});
    const multiMarkers = (playerBar.multiMarkersPlayerBarRenderer =
      playerBar.multiMarkersPlayerBarRenderer || {});
    const markersMap = (multiMarkers.markersMap = multiMarkers.markersMap || []);
    for (let i = markersMap.length - 1; i >= 0; i--) {
      const key = markersMap[i] && markersMap[i].key;
      if (key === 'DESCRIPTION_CHAPTERS' || key === 'AUTO_CHAPTERS') markersMap.splice(i, 1);
    }
    markersMap.push({ key: 'DESCRIPTION_CHAPTERS', value: { chapters: buildChapters(tracks) } });
    return true;
  }

  function mirroredTracks(videoId) {
    if (!videoId) return null;
    try {
      const raw = localStorage.getItem(MIRROR_PREFIX + videoId);
      if (!raw) return null;
      const tracks = JSON.parse(raw);
      return Array.isArray(tracks) ? tracks : null;
    } catch (err) {
      return null;
    }
  }

  function patchResponse(response) {
    const videoId = response && response.videoDetails && response.videoDetails.videoId;
    const tracks = mirroredTracks(videoId);
    const changed = tracks ? spliceChapters(response, tracks) : false;
    if (changed) console.info('[YTT] injected', tracks.length, 'chapters into player data for', videoId);
    return changed;
  }

  // Initial page load: the player reads window.ytInitialPlayerResponse from an
  // inline script. Trap the property so the data is patched before the player
  // boots. YouTube assigns it (never `var`-declares before us at
  // document_start), so the property is configurable; guard anyway.
  function installInitialResponseTrap() {
    let current = window.ytInitialPlayerResponse;
    if (current) patchResponse(current); // we ran after the inline data
    try {
      Object.defineProperty(window, 'ytInitialPlayerResponse', {
        configurable: true,
        get() {
          return current;
        },
        set(value) {
          patchResponse(value);
          current = value;
        },
      });
    } catch (err) {
      /* non-configurable — the direct patch above was the best effort */
    }
  }

  // SPA navigations fetch fresh player data from /youtubei/v1/player.
  function installFetchPatch() {
    const originalFetch = window.fetch;
    window.fetch = async function (input) {
      const response = await originalFetch.apply(this, arguments);
      try {
        const url = typeof input === 'string' ? input : input && input.url;
        if (url && url.indexOf('/youtubei/v1/player') !== -1) {
          const data = await response.clone().json();
          if (patchResponse(data)) {
            return new Response(JSON.stringify(data), {
              status: response.status,
              statusText: response.statusText,
              headers: response.headers,
            });
          }
        }
      } catch (err) {
        /* never break YouTube's own request handling */
      }
      return response;
    };
  }

  // The isolated world asks for an in-place player-data reload after an
  // import/clear, so injected chapters appear/disappear without navigation.
  function installReloadListener() {
    window.addEventListener('message', (event) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.type !== RELOAD_MSG || typeof data.videoId !== 'string') return;
      const player = document.getElementById('movie_player');
      if (player && typeof player.loadVideoById === 'function') {
        player.loadVideoById({ videoId: data.videoId, startSeconds: data.startSeconds || 0 });
      }
    });
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    installInitialResponseTrap();
    installFetchPatch();
    installReloadListener();
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { buildChapters, spliceChapters };
  }
})();
