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
