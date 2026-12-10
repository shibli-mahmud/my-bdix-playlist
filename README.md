# My BDIX IPTV Playlist

One merged playlist built from ~30 public Bangladeshi IPTV playlists on GitHub.
Every stream is **tested from my own network** before it goes in, so the list only contains channels that actually play on my ISP.

## Files

| File | What it is |
|---|---|
| `playlist.m3u` | The playlist for Televizo / any IPTV player. |
| `channels.json` | Same channels as structured data (name, category, logo, streams with headers and DRM keys, speed info). Use this from a custom app. |
| `report.json` | Build stats: per-source counts, per-category counts, why streams failed. |
| `sources.json` | The playlists that get merged. Add/remove entries here. |
| `build.mjs` | Fetches sources, removes duplicates, tests every stream, sorts into categories, writes the files above. |
| `update.ps1` | Runs `build.mjs` and pushes the result to GitHub. |

## Commands

```powershell
node build.mjs             # full build: fetch + test everything (~30-40 min)
node build.mjs --no-test   # re-sort/rename using the last test results (seconds)
.\update.ps1               # full build, then commit + push if anything changed
```

Requires Node.js 18+. No npm install needed.

## How a stream is judged "working"

- HLS (`.m3u8`): opens the playlist, follows to the lowest-quality variant, downloads the newest video segment.
  It is marked **smooth** if it downloaded at least 1.2x faster than the stream's bitrate.
- Direct streams (`.ts`, radio): must deliver real video/audio data, not an error page.
- DASH (`.mpd`, often with ClearKey DRM): the manifest must be reachable; DRM keys are passed through to the player.
- Each channel keeps its best 2 working streams (main + "Backup").

## Automatic updates

The test must run on the home network, so updates run on this PC through Windows Task Scheduler, not GitHub Actions
(GitHub's servers are abroad and cannot see BDIX servers).

```powershell
schtasks /Create /TN "BDIX Playlist Update" /SC HOURLY /MO 6 /TR "powershell -NoProfile -ExecutionPolicy Bypass -File \"E:\Business Projects\BDIX IPTV\my-bdix-playlist\update.ps1\""
```

Player URL once pushed to GitHub:

```
https://raw.githubusercontent.com/<github-user>/<repo-name>/main/playlist.m3u
```
