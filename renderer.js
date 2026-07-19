// Chapter UI: seekbar markers, now-playing label, tracklist panel.
// All rendering is additive overlay; teardownChapters removes everything.
(function () {
  'use strict';

  const SELECTORS = {
    player: '#movie_player',
    video: 'video.html5-main-video',
    videoFallback: 'video',
    progressBar: '.ytp-progress-bar',
    progressBarContainer: '.ytp-progress-bar-container',
    tooltipTextWrapper: '.ytp-tooltip-text-wrapper',
    tooltip: '.ytp-tooltip',
    timeDisplay: '.ytp-time-display',
    sidebarInner: '#secondary-inner',
    sidebar: '#secondary',
  };
  const AD_CLASS = 'ad-showing';

  const YTT = (globalThis.YTT = globalThis.YTT || {});

  let ui = null; // active UI state, null when nothing rendered
  let renderCall = 0; // token to cancel superseded in-flight renders

  function formatTime(t) {
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = Math.floor(t % 60);
    const ss = String(s).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }

  function waitForElement(selector, timeoutMs = 10000) {
    return new Promise((resolve) => {
      const found = document.querySelector(selector);
      if (found) return resolve(found);
      const observer = new MutationObserver(() => {
        const el = document.querySelector(selector);
        if (el) {
          observer.disconnect();
          clearTimeout(timer);
          resolve(el);
        }
      });
      const timer = setTimeout(() => {
        observer.disconnect();
        resolve(null);
      }, timeoutMs);
      observer.observe(document.documentElement, { childList: true, subtree: true });
    });
  }

  // Index of the last track with t <= time, or -1 before the first track.
  function currentTrackIndex(tracks, time) {
    let index = -1;
    for (let i = 0; i < tracks.length; i++) {
      if (tracks[i].t <= time) index = i;
      else break;
    }
    return index;
  }

  function renderMarkers(uiState) {
    const { markerContainer, tracks, video } = uiState;
    markerContainer.textContent = '';
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) return; // live streams etc.
    for (const track of tracks) {
      if (track.t > duration) continue;
      const marker = document.createElement('div');
      marker.className = 'ytt-marker';
      marker.style.left = (track.t / duration) * 100 + '%';
      markerContainer.appendChild(marker);
    }
  }

  function updateNowPlaying(uiState) {
    const { video, player, tracks, nowPlayingEl, markerContainer, rows } = uiState;
    const inAd = player.classList.contains(AD_CLASS);
    markerContainer.classList.toggle('ytt-hidden', inAd);
    if (inAd) {
      nowPlayingEl.classList.add('ytt-hidden');
      return; // ad time is not set time
    }
    const index = currentTrackIndex(tracks, video.currentTime);
    if (index === -1) {
      nowPlayingEl.classList.add('ytt-hidden');
    } else {
      nowPlayingEl.classList.remove('ytt-hidden');
      nowPlayingEl.textContent = '• ' + tracks[index].label;
    }
    rows.forEach((row, i) => row.classList.toggle('ytt-current', i === index));
  }

  function buildPanel(uiState, onClear) {
    const panel = document.createElement('div');
    panel.className = 'ytt-panel';

    const header = document.createElement('div');
    header.className = 'ytt-panel-header';
    const title = document.createElement('span');
    title.className = 'ytt-panel-title';
    title.textContent = '♪ Tracklist';
    const clearBtn = document.createElement('button');
    clearBtn.className = 'ytt-clear-btn';
    clearBtn.title = 'Remove this tracklist';
    clearBtn.textContent = '✕';
    clearBtn.addEventListener('click', () => onClear());
    header.append(title, clearBtn);

    const list = document.createElement('div');
    list.className = 'ytt-panel-list';
    uiState.rows = uiState.tracks.map((track) => {
      const row = document.createElement('button');
      row.className = 'ytt-row';
      row.title = track.label; // full title on hover for long names
      const time = document.createElement('span');
      time.className = 'ytt-row-time';
      time.textContent = formatTime(track.t);
      const label = document.createElement('span');
      label.className = 'ytt-row-label';
      label.textContent = track.label;
      row.append(time, label);
      row.addEventListener('click', () => {
        if (uiState.player.classList.contains(AD_CLASS)) return;
        uiState.video.currentTime = track.t; // seek only; play state untouched
      });
      list.appendChild(row);
      return row;
    });

    panel.append(header, list);
    return panel;
  }

  // playerUi: false renders the sidebar panel only — used while native
  // chapters (injected by page.js) own the seekbar and chapter title.
  // Fallback-mode hover title: mirrors native chapters by showing the hovered
  // track's title inside YouTube's own seek-preview tooltip.
  function attachHoverTitle(uiState, progressBar) {
    const { player, video, tracks } = uiState;
    const hoverZone = player.querySelector(SELECTORS.progressBarContainer) || progressBar;
    const titleEl = document.createElement('span');
    titleEl.className = 'ytt-hover-title';
    const onMove = (event) => {
      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      if (player.classList.contains(AD_CLASS)) return;
      const rect = progressBar.getBoundingClientRect();
      if (rect.width <= 0) return;
      const frac = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      const index = currentTrackIndex(tracks, frac * duration);
      if (index === -1) {
        titleEl.remove();
        return;
      }
      titleEl.textContent = tracks[index].label;
      const host =
        player.querySelector(SELECTORS.tooltipTextWrapper) || player.querySelector(SELECTORS.tooltip);
      if (host && titleEl.parentElement !== host) host.prepend(titleEl);
    };
    hoverZone.addEventListener('mousemove', onMove);
    uiState.cleanupFns.push(() => hoverZone.removeEventListener('mousemove', onMove));
    uiState.nodes.push(titleEl);
  }

  async function renderChapters(tracks, { onClear, playerUi = true }) {
    teardownChapters();
    const call = ++renderCall; // capture AFTER teardown's bump so it stays current
    const player = await waitForElement(SELECTORS.player);
    if (call !== renderCall) return; // superseded by newer render/teardown
    if (!player) return;
    const video = player.querySelector(SELECTORS.video) || player.querySelector(SELECTORS.videoFallback);
    const progressBar = player.querySelector(SELECTORS.progressBar);
    const timeDisplay = player.querySelector(SELECTORS.timeDisplay);
    const sidebar =
      document.querySelector(SELECTORS.sidebarInner) || document.querySelector(SELECTORS.sidebar);
    if (!video || !progressBar) return;

    const uiState = {
      tracks,
      video,
      player,
      markerContainer: document.createElement('div'),
      nowPlayingEl: document.createElement('span'),
      rows: [],
      nodes: [],
      cleanupFns: [],
    };

    // 1. Seekbar markers (fallback only — skipped when native chapters render)
    uiState.markerContainer.className = 'ytt-markers';
    if (playerUi) {
      progressBar.appendChild(uiState.markerContainer);
      uiState.nodes.push(uiState.markerContainer);
      renderMarkers(uiState);
      attachHoverTitle(uiState, progressBar);
    }

    // 2. Now-playing label, right after the time display (fallback only)
    uiState.nowPlayingEl.className = 'ytt-now-playing ytt-hidden';
    if (playerUi && timeDisplay) {
      timeDisplay.insertAdjacentElement('afterend', uiState.nowPlayingEl);
      uiState.nodes.push(uiState.nowPlayingEl);
    }

    // 3. Tracklist panel at the top of the sidebar
    if (sidebar) {
      const panel = buildPanel(uiState, onClear);
      sidebar.prepend(panel);
      uiState.nodes.push(panel);
    }

    const onTimeUpdate = () => updateNowPlaying(uiState);
    const onDurationChange = () => renderMarkers(uiState);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('durationchange', onDurationChange);
    uiState.cleanupFns.push(() => video.removeEventListener('timeupdate', onTimeUpdate));
    uiState.cleanupFns.push(() => video.removeEventListener('durationchange', onDurationChange));
    updateNowPlaying(uiState);

    ui = uiState;
  }

  function teardownChapters() {
    renderCall++; // cancel any in-flight renderChapters
    if (!ui) return;
    ui.cleanupFns.forEach((fn) => fn());
    ui.nodes.forEach((node) => node.remove());
    ui = null;
  }

  YTT.renderChapters = renderChapters;
  YTT.teardownChapters = teardownChapters;
  YTT.waitForElement = waitForElement;
})();
