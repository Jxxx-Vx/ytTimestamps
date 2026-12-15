# YouTube Tracklist Chapters

<img src="icons/icon128.png" alt="" width="64" align="right">

A Chrome extension for watching music sets and mixes on YouTube.

Long mixes often have no chapters, but someone in the comments has usually posted a
tracklist with timestamps. This extension turns that comment into real chapters on
the player with one click.

**1. Click "♪ Use as tracklist" on a comment that contains timestamps.**

<img src="docs/images/comment.png" alt="A YouTube comment listing songs with timestamps, with a '♪ Use as tracklist' button underneath" width="600">

**2. The tracklist appears beside the player, with the current song highlighted.**

<img src="docs/images/panel.png" alt="The Tracklist panel listing each song's start time and title, with the current song highlighted" width="360">

**3. Each song appears as a section of the seekbar.** Hover over the bar to see
which song plays at that point. The current song is named next to the time.

<img src="docs/images/seekbar.jpg" alt="The YouTube seekbar split into sections, one per song, with a hover preview showing the song title at 12:41 and the current song named next to the time" width="700">

## Features

- **One-click import.** Any comment that contains a tracklist gets a
  **♪ Use as tracklist** button.
- **Native YouTube chapters.** The segmented seekbar, chapter title and hover preview
  all work as if the uploader had added the chapters. If YouTube won't show them, the
  extension draws its own seekbar markers and a now-playing label instead.
- **Tracklist panel.** Click a track to jump to it, and hover to see long titles in full.
- **Saved per video.** The tracklist comes back when you refresh or revisit the
  video. Import another comment to replace it, or click **✕** on the panel to remove it.
- **Private.** It doesn't use API keys, contact any server or track you. Tracklists
  are stored only in your browser.

## Installation

The extension isn't on the Chrome Web Store, so you load it unpacked:

1. Clone or download this repository.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the repository folder.
4. Open or reload a YouTube video.

## Usage

1. Open a video that has a tracklist in its comments.
2. Scroll to the comment and click **♪ Use as tracklist**.
3. The player reloads in place, keeping your position, and shows the chapters.

The parser accepts most tracklist styles:

```
0:00 Intro
1. 03:45 Artist - Song (feat. Someone)
[12:30] Another Artist – Another Song
1:02:15 - 1:06:40 Song with a time range
Song with the time at the end 1:10:05
```

A comment needs at least two timestamped lines to count as a tracklist. If the first
track starts after 0:00, an "Intro" chapter is added before it, because YouTube
requires chapters to start at 0:00.

## How it works

The extension uses Manifest V3 and plain JavaScript, with no build step and no
dependencies. It only asks for the `storage` permission and only runs on
`https://www.youtube.com/*`.

| File | Role |
|------|------|
| `parser.js` | Turns comment text into `[{ t, label }]` (a pure function) |
| `storage.js` | Saves tracklists in `chrome.storage.local`, plus a `localStorage` mirror that `page.js` reads |
| `comments.js` | Watches the comments section and adds the import button |
| `page.js` | Runs in the page itself and adds the saved chapters to YouTube's player data |
| `renderer.js` | Draws the tracklist panel and the fallback seekbar markers |
| `content.js` | Handles YouTube's page navigation and checks whether native chapters appeared |
| `styles.css` | Styles everything the extension adds, in light and dark mode |

## Development

You need Node 18 or newer. Run the tests from the repository root:

```sh
node --test
```

After you change the code, click the reload icon on the extension's card in
`chrome://extensions`, then refresh the YouTube tab.

YouTube changes its page markup from time to time. The selectors the extension
relies on are kept as constants near the top of each file, so they're quick to update.

## Limitations

- It only supports desktop `www.youtube.com`, not mobile or YouTube Music.
- Tracklists can't be edited in the extension. To fix one, import a different comment.
- Live streams get the tracklist panel but no seekbar markers.
