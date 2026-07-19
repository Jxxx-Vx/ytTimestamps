# YouTube Tracklist Chapters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Chrome extension that imports song tracklists from YouTube comments (via a per-comment button) and renders them as chapters — seekbar markers, now-playing label, clickable panel — persisted per video.

**Architecture:** Manifest V3, plain-JS content scripts sharing one isolated world via a `globalThis.YTT` namespace. Manual flow only: user clicks a button injected on tracklist comments; parsed tracks are stored in `chrome.storage.local` keyed by video ID and re-rendered on load and SPA navigation. All UI is additive overlay — YouTube's player data is never patched.

**Tech Stack:** Vanilla JavaScript (no build step, no dependencies), Chrome extension MV3, `node --test` + `node:assert` for parser/storage tests.

**Spec:** `docs/superpowers/specs/2026-07-18-yt-tracklist-chapters-design.md`

## Global Constraints

- Manifest V3; content scripts on `https://www.youtube.com/*` only; sole permission: `storage`.
- No background service worker, no options page, no npm packages, no build step. Repo has no `package.json`.
- Node ≥ 18 required for tests (`node --test`); no test dependencies.
- All shared code hangs off `globalThis.YTT` (files are classic scripts wrapped in IIFEs).
- Files usable from Node (`parser.js`, `storage.js`) export CommonJS behind `typeof module !== 'undefined' && module.exports` guards.
- Storage schema: key `"v:<videoId>"` → `{ version: 1, tracks: [{t, label}], savedAt: ISO string }`. `tracks` sorted ascending by `t`, deduped by `t`.
- A comment qualifies as a tracklist iff `parseTracklist(text).length >= 2`.
- All YouTube DOM selectors live in a single `SELECTORS` constants block at the top of the file that uses them.
- Manifest script order (dependency order): `parser.js`, `storage.js`, `renderer.js`, `comments.js`, `content.js`.
- Every commit leaves the repo in a loadable-extension state (from Task 2 onward).
- Extension display name: `YouTube Tracklist Chapters`, version `0.1.0`.

---

### Task 1: Tracklist parser (TDD)

**Files:**
- Create: `tests/parser.test.js`
- Create: `parser.js`

**Interfaces:**
- Consumes: nothing (pure function, no DOM, no chrome APIs).
- Produces: `YTT.parseTracklist(text: string) → Array<{t: number, label: string}>` — sorted ascending by `t`, deduped by `t`, `t` in seconds. Also CommonJS-exported as `{ parseTracklist }` for tests. Later tasks call it via `YTT.parseTracklist`.

- [ ] **Step 1: Verify Node is available and ≥ 18**

Run: `node --version`
Expected: `v18.x` or higher (v20+/v22+ fine). If missing, stop and report — tests cannot run.

- [ ] **Step 2: Write the failing tests**

Create `tests/parser.test.js`:

```js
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
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `node --test`
Expected: FAIL — `Cannot find module '../parser.js'`.

- [ ] **Step 4: Write the parser**

Create `parser.js`:

```js
// Parses tracklist text (e.g. a YouTube comment) into [{t, label}] entries.
// Pure logic: no DOM, no chrome APIs. Loaded as a content script (attaches to
// the YTT namespace) and requirable from Node for tests.
(function () {
  'use strict';

  // (hh:)mm:ss or m:ss — validity and surrounding-character guards applied in code
  const TIME_RE = /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})/g;
  // "1." / "2)" / "03 -" style list numbering at the start of a label
  const LIST_PREFIX_RE = /^\s*\d{1,3}\s*[.)\-–—:]\s*/;
  // Brackets/parens are not junk — they may open a label like "(Intro)"
  const LEADING_JUNK_RE = /^[\s\-–—|:.,>~•*]+/;
  // Trailing: whitespace and dash/pipe/colon only — never parens/brackets,
  // so labels like "Song (feat. X)" survive.
  const TRAILING_JUNK_RE = /[\s\-–—|:]+$/;
  // "- 5:00" / "to 5:00" range tail immediately after the start timestamp
  const RANGE_RE = /^\s*(?:-|–|—|~|to)\s*(?:\d{1,2}:)?\d{1,2}:\d{2}/;
  // Brackets/parens wrapping the timestamp itself: "[0:00]" / "(3:45)"
  const WRAP_PAIRS = { '[': ']', '(': ')' };

  function toSeconds(h, m, s) {
    return (h ? Number(h) * 3600 : 0) + Number(m) * 60 + Number(s);
  }

  // First valid timestamp in a line → {index, length, t} | null
  function findTimestamp(line) {
    TIME_RE.lastIndex = 0;
    let match;
    while ((match = TIME_RE.exec(line)) !== null) {
      const [full, h, m, s] = match;
      const before = line[match.index - 1];
      const after = line[match.index + full.length];
      // Reject matches embedded in longer digit/colon runs (e.g. "12:345")
      if (before && /[\d:]/.test(before)) continue;
      if (after && /[\d:]/.test(after)) continue;
      if (Number(s) >= 60) continue;
      if (h !== undefined && Number(m) >= 60) continue;
      return { index: match.index, length: full.length, t: toSeconds(h, m, s) };
    }
    return null;
  }

  function cleanLabel(rawBefore, rawAfter) {
    // Range case: "3:45 - 5:00 Song" — drop the end timestamp too
    const after = rawAfter.replace(RANGE_RE, '');
    let label = (rawBefore + ' ' + after).trim();
    label = label.replace(LIST_PREFIX_RE, '');
    label = label.replace(LEADING_JUNK_RE, '');
    label = label.replace(TRAILING_JUNK_RE, '');
    label = label.replace(/\s+/g, ' ').trim();
    return label || '(untitled)';
  }

  function parseTracklist(text) {
    const entries = [];
    for (const line of String(text || '').split(/\r?\n/)) {
      const ts = findTimestamp(line);
      if (!ts) continue;
      let start = ts.index;
      let end = ts.index + ts.length;
      // "[0:00]" / "(3:45)": strip the wrapping pair with the timestamp.
      // wrapClose is undefined at start-of-line or for non-wrap chars, which
      // also keeps an end-of-line timestamp from matching undefined===undefined.
      const wrapClose = WRAP_PAIRS[line[start - 1]];
      if (wrapClose && wrapClose === line[end]) {
        start--;
        end++;
      }
      const before = line.slice(0, start);
      const after = line.slice(end);
      entries.push({ t: ts.t, label: cleanLabel(before, after) });
    }
    entries.sort((a, b) => a.t - b.t);
    const seen = new Set();
    const deduped = [];
    for (const entry of entries) {
      if (seen.has(entry.t)) continue;
      seen.add(entry.t);
      deduped.push(entry);
    }
    return deduped;
  }

  const YTT = (globalThis.YTT = globalThis.YTT || {});
  YTT.parseTracklist = parseTracklist;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { parseTracklist };
  }
})();
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test`
Expected: all 18 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add parser.js tests/parser.test.js
git commit -m "feat: tracklist parser with node --test coverage"
```

---

### Task 2: Storage helpers (TDD) + loadable extension skeleton

**Files:**
- Create: `tests/storage.test.js`
- Create: `storage.js`
- Create: `manifest.json`
- Create: `renderer.js` (stub — replaced in Task 3)
- Create: `comments.js` (stub — replaced in Task 4)
- Create: `content.js` (stub — replaced in Task 5)
- Create: `styles.css` (empty — filled in Tasks 3–4)

**Interfaces:**
- Consumes: `chrome.storage.local` (promise-based MV3 API).
- Produces: `YTT.getTracklist(videoId) → Promise<Array<{t,label}> | null>`, `YTT.saveTracklist(videoId, tracks) → Promise<void>`, `YTT.clearTracklist(videoId) → Promise<void>`. CommonJS-exported as `{ getTracklist, saveTracklist, clearTracklist }` for tests. Storage keys: `"v:" + videoId`.

- [ ] **Step 1: Write the failing tests**

Create `tests/storage.test.js`:

```js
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

const { getTracklist, saveTracklist, clearTracklist } = require('../storage.js');

beforeEach(() => backing.clear());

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
```

- [ ] **Step 2: Run tests to verify the new ones fail**

Run: `node --test`
Expected: parser tests PASS; storage tests FAIL — `Cannot find module '../storage.js'`.

- [ ] **Step 3: Write storage.js**

Create `storage.js`:

```js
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: all parser + storage tests PASS (23 total).

- [ ] **Step 5: Create the manifest and stub files (loadable skeleton)**

Create `manifest.json`:

```json
{
  "manifest_version": 3,
  "name": "YouTube Tracklist Chapters",
  "version": "0.1.0",
  "description": "Import song tracklists from YouTube comments and show them as chapters on the player.",
  "permissions": ["storage"],
  "content_scripts": [
    {
      "matches": ["https://www.youtube.com/*"],
      "js": ["parser.js", "storage.js", "renderer.js", "comments.js", "content.js"],
      "css": ["styles.css"],
      "run_at": "document_idle"
    }
  ]
}
```

Create `renderer.js`, `comments.js`, and `content.js`, each with exactly this stub content (replaced by Tasks 3–5):

```js
// Stub — implemented in a later task.
(function () {
  'use strict';
  globalThis.YTT = globalThis.YTT || {};
})();
```

Create `styles.css` containing only:

```css
/* YouTube Tracklist Chapters — filled in by renderer/comments tasks */
```

- [ ] **Step 6: Syntax-check every content script**

Run: `node --check parser.js; node --check storage.js; node --check renderer.js; node --check comments.js; node --check content.js`
Expected: no output from any (exit 0). Also confirm the manifest parses: `node -e "JSON.parse(require('fs').readFileSync('manifest.json','utf8')); console.log('manifest ok')"` → prints `manifest ok`.

- [ ] **Step 7: Commit**

```bash
git add storage.js tests/storage.test.js manifest.json renderer.js comments.js content.js styles.css
git commit -m "feat: storage helpers + loadable MV3 extension skeleton"
```

---

### Task 3: Chapter UI renderer + player/panel styles

**Files:**
- Modify: `renderer.js` (replace stub entirely)
- Modify: `styles.css` (replace placeholder entirely)

**Interfaces:**
- Consumes: nothing from other YTT modules (self-contained DOM logic).
- Produces:
  - `YTT.renderChapters(tracks, {onClear}) → Promise<void>` — renders markers + now-playing + panel for the current player; tears down any prior UI first. `onClear` is called with no args when the panel's ✕ is clicked.
  - `YTT.teardownChapters() → void` — removes all injected UI and listeners; safe to call when nothing is rendered; cancels any in-flight `renderChapters`.
  - `YTT.waitForElement(selector, timeoutMs?) → Promise<Element|null>` — used by Task 4.

- [ ] **Step 1: Replace renderer.js stub with the implementation**

Replace the entire contents of `renderer.js` with:

```js
// Chapter UI: seekbar markers, now-playing label, tracklist panel.
// All rendering is additive overlay; teardownChapters removes everything.
(function () {
  'use strict';

  const SELECTORS = {
    player: '#movie_player',
    video: 'video.html5-main-video',
    videoFallback: 'video',
    progressBar: '.ytp-progress-bar',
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

  async function renderChapters(tracks, { onClear }) {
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

    // 1. Seekbar markers
    uiState.markerContainer.className = 'ytt-markers';
    progressBar.appendChild(uiState.markerContainer);
    uiState.nodes.push(uiState.markerContainer);
    renderMarkers(uiState);

    // 2. Now-playing label, right after the time display
    uiState.nowPlayingEl.className = 'ytt-now-playing ytt-hidden';
    if (timeDisplay) {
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
```

- [ ] **Step 2: Replace styles.css with player + panel styles**

Replace the entire contents of `styles.css` with:

```css
/* YouTube Tracklist Chapters */

.ytt-hidden {
  display: none !important;
}

/* --- Seekbar markers --- */
.ytt-markers {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 40;
}
.ytt-marker {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: rgba(255, 255, 255, 0.9);
}

/* --- Now-playing label (player chrome is always dark) --- */
.ytt-now-playing {
  display: inline-block;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: middle;
  align-self: center;
  margin-left: 8px;
  color: #ddd;
}

/* --- Tracklist panel --- */
.ytt-panel {
  border: 1px solid var(--yt-spec-10-percent-layer, rgba(128, 128, 128, 0.3));
  border-radius: 12px;
  margin-bottom: 12px;
  overflow: hidden;
  background: var(--yt-spec-base-background, transparent);
  font-family: "Roboto", "Arial", sans-serif;
}
.ytt-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  font-size: 15px;
  font-weight: 500;
  color: var(--yt-spec-text-primary, #0f0f0f);
}
.ytt-clear-btn {
  border: none;
  background: none;
  cursor: pointer;
  font-size: 14px;
  color: var(--yt-spec-text-secondary, #606060);
  padding: 4px 8px;
  border-radius: 8px;
}
.ytt-clear-btn:hover {
  background: var(--yt-spec-10-percent-layer, rgba(128, 128, 128, 0.2));
}
.ytt-panel-list {
  max-height: 320px;
  overflow-y: auto;
  padding: 4px 0 8px;
}
.ytt-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
  width: 100%;
  border: none;
  background: none;
  cursor: pointer;
  text-align: left;
  padding: 6px 14px;
  font-size: 13px;
  color: var(--yt-spec-text-primary, #0f0f0f);
}
.ytt-row:hover {
  background: var(--yt-spec-10-percent-layer, rgba(128, 128, 128, 0.15));
}
.ytt-row.ytt-current {
  background: var(--yt-spec-badge-chip-background, rgba(0, 0, 0, 0.05));
  font-weight: 500;
}
.ytt-row-time {
  color: var(--yt-spec-call-to-action, #065fd4);
  font-variant-numeric: tabular-nums;
  flex: none;
}
.ytt-row-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
```

- [ ] **Step 3: Syntax-check and run the test suite**

Run: `node --check renderer.js`
Expected: no output (exit 0).
Run: `node --test`
Expected: all tests still PASS (renderer has no unit tests — it is DOM-bound and verified end-to-end in Task 6).

- [ ] **Step 4: Commit**

```bash
git add renderer.js styles.css
git commit -m "feat: chapter UI renderer (markers, now-playing, panel)"
```

---

### Task 4: Comment watcher + import button

**Files:**
- Modify: `comments.js` (replace stub entirely)
- Modify: `styles.css` (append button styles at the end)

**Interfaces:**
- Consumes: `YTT.parseTracklist(text)` (Task 1), `YTT.waitForElement(selector, timeoutMs)` (Task 3).
- Produces:
  - `YTT.startCommentWatcher(onImport) → Promise<void>` — begins observing comments, injecting a "♪ Use as tracklist" button on qualifying comments. `onImport(tracks)` is called (may be async) with the freshly parsed tracks when a button is clicked.
  - `YTT.stopCommentWatcher() → void` — disconnects the observer and invalidates any in-flight start; safe to call anytime.

- [ ] **Step 1: Replace comments.js stub with the implementation**

Replace the entire contents of `comments.js` with:

```js
// Watches the comments section and injects "♪ Use as tracklist" buttons on
// comments that parse to >= 2 tracklist entries.
(function () {
  'use strict';

  const SELECTORS = {
    commentsRoot: 'ytd-comments#comments',
    comment: 'ytd-comment-view-model, ytd-comment-renderer',
    commentText: '#content-text',
    actionRow: '#action-buttons, ytd-comment-engagement-bar #toolbar',
  };

  const BUTTON_CLASS = 'ytt-import-btn';
  const SIG_ATTR = 'data-ytt-sig';
  const MIN_TRACKS = 2;
  const SCAN_DEBOUNCE_MS = 250;

  const YTT = (globalThis.YTT = globalThis.YTT || {});

  let observer = null;
  let importHandler = null;
  let watchToken = 0;

  // Cheap change signature: YouTube recycles comment nodes while scrolling,
  // so a signature mismatch means "this element now shows different text".
  function signatureOf(text) {
    return text.length + ':' + text.slice(0, 40);
  }

  function evaluateComment(commentEl) {
    const textEl = commentEl.querySelector(SELECTORS.commentText);
    if (!textEl) return;
    const text = textEl.textContent || '';
    const sig = signatureOf(text);
    if (commentEl.getAttribute(SIG_ATTR) === sig) return; // unchanged
    commentEl.setAttribute(SIG_ATTR, sig);

    const staleBtn = commentEl.querySelector('.' + BUTTON_CLASS);
    if (staleBtn) staleBtn.remove();

    if (YTT.parseTracklist(text).length < MIN_TRACKS) return;

    const btn = document.createElement('button');
    btn.className = BUTTON_CLASS;
    btn.textContent = '♪ Use as tracklist';
    btn.addEventListener('click', async () => {
      btn.disabled = true; // sync, so a second click can't start a second import
      // Re-parse at click time: the node may have been recycled since injection
      const liveTextEl = commentEl.querySelector(SELECTORS.commentText);
      const tracks = YTT.parseTracklist(liveTextEl ? liveTextEl.textContent : '');
      if (tracks.length < MIN_TRACKS || !importHandler) {
        btn.disabled = false;
        return;
      }
      try {
        await importHandler(tracks);
      } catch (err) {
        console.warn('[YTT] tracklist import failed', err);
        btn.disabled = false;
        return;
      }
      btn.textContent = '✓ Imported';
      setTimeout(() => {
        btn.textContent = '♪ Use as tracklist';
        btn.disabled = false;
      }, 2000);
    });

    const actionRow = commentEl.querySelector(SELECTORS.actionRow);
    if (actionRow) actionRow.appendChild(btn);
    else textEl.insertAdjacentElement('afterend', btn);
  }

  function scan(root) {
    root.querySelectorAll(SELECTORS.comment).forEach(evaluateComment);
  }

  async function startCommentWatcher(onImport) {
    stopCommentWatcher();
    const token = ++watchToken;
    const commentsRoot = await YTT.waitForElement(SELECTORS.commentsRoot, 30000);
    if (token !== watchToken || !commentsRoot) return; // superseded or no comments UI
    importHandler = onImport; // installed only once this watcher is current
    scan(commentsRoot);
    let scheduled = false;
    observer = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      setTimeout(() => {
        scheduled = false;
        // Token gate: a stop/restart may have landed while this was debounced
        if (token === watchToken) scan(commentsRoot); // signature check makes re-scans cheap
      }, SCAN_DEBOUNCE_MS);
    });
    observer.observe(commentsRoot, { childList: true, subtree: true, characterData: true });
  }

  function stopCommentWatcher() {
    watchToken++;
    if (observer) observer.disconnect();
    observer = null;
    importHandler = null;
  }

  YTT.startCommentWatcher = startCommentWatcher;
  YTT.stopCommentWatcher = stopCommentWatcher;
})();
```

Note the ordering inside `startCommentWatcher`: `stopCommentWatcher()` runs first, and `importHandler` is installed only after the post-await token check — a superseded start never installs its handler, and clicks landing in the wait window are dropped rather than imported under the wrong video ID.

- [ ] **Step 2: Append button styles to styles.css**

Append to the end of `styles.css`:

```css
/* --- Comment import button --- */
.ytt-import-btn {
  border: none;
  border-radius: 14px;
  padding: 4px 12px;
  margin-left: 8px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  background: var(--yt-spec-badge-chip-background, rgba(0, 0, 0, 0.05));
  color: var(--yt-spec-text-primary, #0f0f0f);
}
.ytt-import-btn:hover {
  background: var(--yt-spec-10-percent-layer, rgba(128, 128, 128, 0.2));
}
.ytt-import-btn:disabled {
  cursor: default;
  opacity: 0.8;
}
```

- [ ] **Step 3: Syntax-check and run the test suite**

Run: `node --check comments.js`
Expected: no output (exit 0).
Run: `node --test`
Expected: all tests still PASS.

- [ ] **Step 4: Commit**

```bash
git add comments.js styles.css
git commit -m "feat: comment watcher with tracklist import button"
```

---

### Task 5: Orchestrator (boot, SPA navigation, teardown)

**Files:**
- Modify: `content.js` (replace stub entirely)

**Interfaces:**
- Consumes: `YTT.parseTracklist` indirectly; `YTT.getTracklist` / `YTT.saveTracklist` / `YTT.clearTracklist` (Task 2); `YTT.renderChapters` / `YTT.teardownChapters` (Task 3); `YTT.startCommentWatcher` / `YTT.stopCommentWatcher` (Task 4).
- Produces: nothing for other modules — this is the entry point. Boots on initial load and on every `yt-navigate-finish` event.

- [ ] **Step 1: Replace content.js stub with the implementation**

Replace the entire contents of `content.js` with:

```js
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
```

- [ ] **Step 2: Syntax-check and run the full test suite**

Run: `node --check content.js`
Expected: no output (exit 0).
Run: `node --test`
Expected: all tests PASS.

- [ ] **Step 3: Commit**

```bash
git add content.js
git commit -m "feat: orchestrator wiring boot, SPA navigation, and clear flow"
```

---

### Task 6: End-to-end verification in Chrome

**Files:**
- Modify: any file, only if verification uncovers bugs (fix-forward, one commit per fix).

**Interfaces:**
- Consumes: the complete extension from Tasks 1–5.
- Produces: a verified, working extension.

This task is interactive. If the chrome-devtools MCP tools are available and can attach to a Chrome instance with the extension loaded, use them to drive the checks; otherwise walk the user through the checklist and have them report results. Do not mark this task complete on the strength of the automated tests alone — the spec's manual checklist must actually be exercised in a browser.

- [ ] **Step 1: Load the extension**

Instructions (for the user, or for a browser launched with `--load-extension`):
1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** → select `c:\Users\John\Desktop\projects\ytTimestamps`
4. Expected: "YouTube Tracklist Chapters 0.1.0" appears with no errors.

- [ ] **Step 2: Walk the spec's manual checklist**

On a music set video that has a tracklist comment (any DJ set; tracklist comments are usually pinned or near the top):

1. Scroll to comments → the tracklist comment shows a **♪ Use as tracklist** button; ordinary comments do not.
2. Click it → seekbar markers appear, panel appears in the sidebar, now-playing label appears next to the time display once playback passes the first track.
3. Click a panel row → playback seeks there; the row highlights as current.
4. Refresh (F5) and hard refresh (Ctrl+Shift+R) → chapters restore without touching comments.
5. Click a related video (SPA navigation) → chapter UI disappears. Navigate back → chapters restore.
6. Import a different timestamps comment → it replaces the first import.
7. Click ✕ on the panel → UI disappears; refresh → still gone.
8. Theater mode (t) and fullscreen (f) → markers and label still positioned correctly.

- [ ] **Step 3: Fix anything that failed**

For each failure: diagnose (see `superpowers:systematic-debugging`), fix, re-run `node --test` plus the failed checklist item, and commit the fix separately:

```bash
git add <changed files>
git commit -m "fix: <what was wrong>"
```

- [ ] **Step 4: Final commit / wrap-up**

If all checklist items pass with no fixes needed, nothing to commit — report verification results and proceed to `superpowers:finishing-a-development-branch`.
