# YouTube Tracklist Chapters — Design

**Date:** 2026-07-18
**Status:** Approved

## Goal

A Chrome extension for watching music sets/mixes on YouTube. When a video has no
chapters but someone in the comments posted a tracklist (timestamps + song names),
the user clicks a button on that comment and the extension parses it, saves it, and
renders a chapter-like experience on the player. The tracklist persists per video
across refreshes and revisits.

## Decisions (settled during brainstorming)

- **Manual import, not automatic.** The user finds the tracklist comment themselves
  and clicks a "♪ Use as tracklist" button on it. No API keys, no auto-scanning,
  no comment fetching.
- **Full chapter experience:** seekbar markers + now-playing label + clickable
  tracklist panel.
- **Re-import only, no editing UI.** Importing another comment replaces the saved
  tracklist. A ✕ button on the panel clears it.
- **Vanilla JS overlay, no build step.** Manifest V3, load unpacked. The extension
  draws its own DOM on top of YouTube's UI; it never patches YouTube's player data.
- Desktop `www.youtube.com` only (not m.youtube.com, not music.youtube.com).

## Architecture

```
ytTimestamps/
├─ manifest.json     MV3 manifest
├─ parser.js         pure function: comment text → track entries
├─ storage.js        chrome.storage.local helpers keyed by video ID
├─ renderer.js       seekbar markers, now-playing label, tracklist panel
├─ comments.js       comment observation + button injection
├─ content.js        orchestrator: boot, SPA navigation, teardown
├─ styles.css        all injected UI styling
└─ tests/
   └─ parser.test.js plain `node --test` tests for the parser
```

No background service worker. No options page. All files are classic content
scripts sharing one isolated world; shared code hangs off a `window.YTT`
namespace object to keep the global scope tidy.

### manifest.json

```json
{
  "manifest_version": 3,
  "name": "YouTube Tracklist Chapters",
  "version": "0.1.0",
  "description": "Import song tracklists from YouTube comments and show them as chapters on the player.",
  "permissions": ["storage"],
  "content_scripts": [{
    "matches": ["https://www.youtube.com/*"],
    "js": ["parser.js", "storage.js", "renderer.js", "comments.js", "content.js"],
    "css": ["styles.css"],
    "run_at": "document_idle"
  }]
}
```

Matches all of youtube.com (not just `/watch*`) because YouTube is a SPA: the user
may land on the homepage and navigate to a video without a page load. `content.js`
activates/deactivates based on the current URL.

## Data model

`chrome.storage.local`, one key per video:

- **Key:** `"v:<videoId>"` (e.g. `"v:dQw4w9WgXcQ"`)
- **Value:**
  ```json
  {
    "version": 1,
    "tracks": [{ "t": 225, "label": "Artist – Song A" }],
    "savedAt": "2026-07-18T12:34:56.000Z"
  }
  ```

`tracks` is sorted ascending by `t` (seconds), deduped by `t`. `storage.js`
exposes `getTracklist(videoId)`, `saveTracklist(videoId, tracks)`,
`clearTracklist(videoId)`.

## Parser (`parser.js`)

`YTT.parseTracklist(text) → Array<{t: number, label: string}>` — pure, no DOM.
Also CommonJS-exported behind a `typeof module !== 'undefined'` guard so Node
tests can `require` it.

Rules, applied per line of the input text:

1. **Timestamp match:** first occurrence of `(\d{1,2}:)?\d{1,2}:\d{2}` where the
   match is not embedded in a longer digit/colon run. Seconds must be `< 60`;
   minutes must be `< 60` when an hours part is present. Supports `m:ss`,
   `mm:ss`, `h:mm:ss`, `hh:mm:ss`.
2. **Range handling:** after removing the matched timestamp, if the remainder
   *begins* with a separator (`-`, `–`, `—`, `~`, `to`) followed immediately by
   another timestamp, strip that too (`3:45 - 5:00 Song` → start `3:45`, label
   `Song`).
3. **Label:** whatever remains on the line. Brackets or parens that wrap the
   timestamp itself (`[0:00]`, `(3:45)`) are stripped together with it. Then
   strip leading list numbering (`1.`, `2)`, `01 -`), leading bullet/separator
   characters (whitespace and `-–—|:.,>~•*` — never brackets/parens, so
   `(Intro)` survives), and trailing whitespace plus trailing `-–—|:`
   characters only (never trailing parens/brackets, so `(feat. X)` survives).
   Collapse internal whitespace runs to single spaces.
4. **Empty label** → `"(untitled)"` (keeps the time usable).
5. Lines with no valid timestamp are ignored. The timestamp may sit anywhere in
   the line (`3:45 Song` and `Song 3:45` both work).
6. Result is sorted ascending by `t`, deduped by `t` (first occurrence wins).

A comment **qualifies as a tracklist** iff the parsed result has **≥ 2 entries**.
This same check drives both button visibility and import.

## Comment button (`comments.js`)

- A `MutationObserver` watches the comments section for comment renderer elements
  (selector list covers both `ytd-comment-thread-renderer`/`ytd-comment-renderer`
  and the newer `ytd-comment-view-model`; replies included).
- For each comment element: read its content text (`#content-text`), run
  `parseTracklist`, and if it qualifies, inject a **♪ Use as tracklist** button
  into the comment's action-button row (fallback: append directly after the
  content text element).
- **Node recycling:** YouTube reuses comment DOM nodes while scrolling. Each
  processed element gets a `data-ytt-sig` attribute (text length + first 40
  chars). On mutations, if an element's signature no longer matches, it is
  re-evaluated: stale button removed, new one added if the new text qualifies.
- **Click:** parse the comment's current text → `saveTracklist(videoId, tracks)`
  → re-render the chapter UI. Brief "✓ imported" state on the button for
  feedback.

## Chapter UI (`renderer.js`)

All rendering is additive overlay; teardown removes every injected node and
listener. A `waitForElement(selector, timeout)` helper (MutationObserver-based)
handles YouTube's async page construction. All YouTube selectors are declared in
one constants block at the top of each file for easy repair when YouTube changes
markup.

1. **Seekbar markers** — one container `div` positioned over the player progress
   bar (`.ytp-progress-bar`), containing one 2px-wide vertical marker per track
   at `left: (t / duration) * 100%`. `pointer-events: none` throughout so
   scrubbing is unaffected. Markers re-render on the video's `durationchange`
   event (covers ads swapping the duration and late metadata). Tracks with
   `t > duration` get no marker. If duration is `NaN`/`Infinity` (live streams),
   markers are skipped entirely. The marker container is hidden while the player
   root has the `ad-showing` class (the bar reflects the ad, not the set).
2. **Now-playing label** — a span appended after the player's time display
   (`.ytp-time-display`): `• <label>` of the current track (last track with
   `t <= currentTime`; linear scan, lists are small). Updated on the video's
   `timeupdate`. Hidden before the first track's time. Ellipsized via CSS
   `max-width`. While the player root has the `ad-showing` class, updates pause
   and the label hides (ad time is not set time).
3. **Tracklist panel** — a card inserted at the top of the sidebar
   (`#secondary-inner`, fallback `#secondary`): header row (`♪ Tracklist`,
   ✕ clear button) + scrollable list (capped height) of `time  label` rows.
   Clicking a row sets `video.currentTime = t` (does not change play/pause
   state). The current track's row is highlighted, driven by the same
   `timeupdate` handler. ✕ calls `clearTracklist(videoId)` and tears down all
   chapter UI. Styling prefers YouTube's CSS variables (`--yt-spec-*`) when
   present, but current YouTube no longer defines them (verified live in
   Task 6), so the literal light-theme fallbacks apply, plus explicit
   `html[dark]` overrides — YouTube signals dark mode via a `dark`
   attribute on `<html>`.

## Orchestration (`content.js`)

- On initial load and on every `yt-navigate-finish` event (YouTube's SPA
  navigation signal): tear down any existing UI/observers, then if the URL is a
  `/watch` page, extract the video ID from the `v` query param and boot:
  1. Start the comment-button observer.
  2. `getTracklist(videoId)` — if found, render the chapter UI.
- Boot is idempotent and teardown is safe to call when nothing is rendered.
- Renderer re-binds to the `<video>` element on each boot (YouTube reuses the
  player element across navigations).

## Edge cases

| Case | Behavior |
|---|---|
| Comment has < 2 parseable timestamps | No button shown |
| Timestamp beyond video duration | Row shown in panel, no seekbar marker |
| Live stream (no finite duration) | No markers; panel and now-playing still work if imported |
| Ad playing | Markers and now-playing hidden during `ad-showing`; markers re-render on `durationchange` after the ad |
| Comment DOM node recycled by YouTube | Signature mismatch triggers re-evaluation |
| YouTube markup changes | Selectors centralized per file; single-point fix |
| Video already has native chapters | Extension stays passive unless the user clicks import (their choice) |

## Testing

- **Parser:** `tests/parser.test.js` run with `node --test` (built-in runner,
  `node:assert`, zero dependencies). Covers: `m:ss` / `h:mm:ss`, timestamp at
  start vs. end of line, numbered lists, separator junk, ranges, seconds ≥ 60
  rejected, dedupe + sort, `< 2` entries → not a tracklist, empty label →
  `(untitled)`, plain prose with one incidental timestamp → ignored.
- **Manual checklist** (load unpacked at `chrome://extensions`):
  1. Open a DJ set with a tracklist comment → button appears on that comment
     (and not on ordinary comments).
  2. Click → markers, now-playing, and panel all appear; rows seek; highlight
     follows playback.
  3. Refresh and hard-refresh → chapters restore without touching comments.
  4. SPA-navigate to another video → UI disappears; navigate back → restores.
  5. Import a different comment → replaces. ✕ → clears, survives refresh.
  6. Theater and fullscreen modes → markers/label still correct.

## v1.1 — True native chapters (approved 2026-07-18)

After using v1, the user asked for YouTube's native chapter look instead of the
overlay ticks, plus readable long titles. Approved design:

- **Page-world injection.** A new `page.js` content script runs in the MAIN
  world at `document_start` (MV3 `"world": "MAIN"`). It (a) traps
  `window.ytInitialPlayerResponse` with a property accessor so the initial
  player data is patched before the player boots, and (b) wraps `window.fetch`
  to patch `/youtubei/v1/player` JSON responses on SPA navigations. Patching
  splices a `DESCRIPTION_CHAPTERS` entry into
  `playerOverlays.playerOverlayRenderer.decoratedPlayerBarRenderer
  .decoratedPlayerBarRenderer.playerBar.multiMarkersPlayerBarRenderer
  .markersMap` (creating missing levels), replaces any existing
  `DESCRIPTION_CHAPTERS`/`AUTO_CHAPTERS` entries, and keeps `HEATSEEKER`
  (heatmap). Chapters are `{ chapterRenderer: { title: { simpleText },
  timeRangeStartMillis } }`; if the first track starts after 0:00 an `Intro`
  chapter at 0 is prepended (YouTube's own chapter rule).
- **Synchronous data via localStorage mirror.** `chrome.storage` remains the
  source of truth; `saveTracklist` also writes a mirror to
  `localStorage["ytt:native:<videoId>"]`, `clearTracklist` removes it, and
  boot re-syncs it. The MAIN-world script reads the mirror synchronously —
  no async race at `document_start`, no cross-world messaging for data.
- **Import applies immediately** by asking the player to reload its data in
  place: the isolated world posts `{type:"YTT_RELOAD_PLAYER", videoId,
  startSeconds}` via `window.postMessage`; `page.js` calls
  `#movie_player.loadVideoById({videoId, startSeconds})`. One short buffering
  blip per import (may resume playing); afterwards chapters are fully native
  (segmented bar, hover zoom, native tooltip and chapter title). Clear posts
  the same reload after removing the mirror so native chapters disappear.
- **Overlay demoted to auto-fallback, driven by a watchdog.** A 3 s interval
  watchdog continuously verifies our chapters are rendering natively —
  one-shot detection is insufficient because YouTube's deferred data updates
  (key-moments/metadata refresh) can wipe injected chapters after load. When
  native is missing the watchdog spends one reload nudge, then renders the
  v1 overlay — markers restyled from white ticks to native-style dark gap
  notches; if native later returns, the overlay yields back to panel-only.
  The sidebar tracklist panel always renders (renderer gains a `playerUi`
  flag so the panel can render without markers/label).
- **Title readability:** panel rows get `title` hover tooltips with the full
  label; when native chapters are active the extension sets
  `data-ytt-native` on `<html>` and relaxes YouTube's chapter-title ellipsis
  cap to `max-width: 40vw` under that attribute (so other videos are
  unaffected). The fallback now-playing label is capped at `35vw`.
- **Fallback hover title:** in overlay-fallback mode, hovering the seekbar
  shows the hovered track's title inside YouTube's own seek-preview tooltip
  (a `.ytt-hover-title` span prepended to `.ytp-tooltip-text-wrapper`),
  mirroring what native chapters do. Detection of "native active" requires
  the chapter title to match an injected label (or a segmented bar) —
  YouTube's auto key-moments put "In this video" in the same element.
- **Risk, accepted by user:** relies on undocumented YouTube internals and can
  silently break on YouTube updates; the auto-fallback bounds the damage to
  "overlay look returns".

## Out of scope (future ideas)

- Inline editing of imported tracklists
- Parsing the video description
- Options page, cross-device sync (`storage.sync`), saved-tracklist manager page
- Audio fingerprint song recognition
- `m.youtube.com` / `music.youtube.com` support
