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
