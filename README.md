# Tsugi

An anime schedule and watchlist that runs on any device with a modern browser and installs like an app on iPhone, iPad, Android, Mac, Windows and Linux.

- **Schedule:** the next seven days of episodes in your time zone, with countdowns
- **Browse:** search and filter by genre, year and format
- **Watchlist:** track episodes and scores, and see how many episodes you have left
- **Where to watch:** links to the official streams listed on AniList

Tsugi hosts and embeds no video. It has no ads, trackers or accounts, and its content security policy blocks third-party scripts and frames.

## Run it

There is nothing to build or install. From this folder:

```bash
python3 -m http.server 8123
```

Then open http://localhost:8123. To use it on other devices, serve the folder from any static host over HTTPS, which browsers require for installing and offline use.

## Your data

The watchlist is stored in the browser on each device and does not sync. Use Settings to export it and import it elsewhere. Offline, the app opens with your watchlist and any recently loaded show data.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page shell and security policy |
| `app.js` | Views, AniList requests, watchlist |
| `styles.css` | Layout, light and dark themes |
| `sw.js` | Offline support |
| `manifest.webmanifest` | Install details |

Show data and covers come from the [AniList API](https://docs.anilist.co/). Tsugi is not affiliated with AniList or any streaming service.
