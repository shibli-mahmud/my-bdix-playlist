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

## Channel lineup rules (cable-TV style)

- **Every channel appears once**, in exactly one category. All its working links (from every source) are merged behind it;
  `playlist.m3u` carries the best link, `channels.json` carries up to 5 for automatic failover in the app.
- "NTV" and "NTV HD", "Ekushe TV" and "Ekushey TV", "Somoy TV" and "Somoy News" are treated as one channel.
  Spelling variants are listed in `ALIASES` in `build.mjs`; after each build `report.json -> possibleDuplicates` lists
  pairs that *might* still be the same channel, so new aliases can be added.
- **Fixed channel numbers** like a cable box, stored in `channel-numbers.json` (commit this file; numbers never change):

  | Range | Category | Range | Category |
  |---|---|---|---|
  | 1-99 | Live Events (renumbered each build) | 1501-1699 | Movies |
  | 101-299 | Bangla | 1701-2099 | News |
  | 301-399 | Bangla News | 2101-2399 | Kids |
  | 401-799 | Sports | 2401-2599 | Documentary |
  | 801-899 | Indian Bangla | 2601-2899 | Music |
  | 901-1199 | Hindi | 2901-3099 | Religious |
  | 1201-1499 | English | 3101-3199 / 3201-3999 | Radio / Others |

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

Two update paths work together:

1. **GitHub Actions** (`.github/workflows/update.yml`, once a day, no PC needed): re-downloads every source,
   tests links from GitHub's servers and publishes. Those servers are abroad and cannot reach BDIX-only servers, so
   `build.mjs --cloud` keeps a link that fails there if it passed on a Bangladeshi network within the last 7 days.
   Run it by hand from the repo's Actions tab ("Update playlist" -> Run workflow).
3. **Each app checks the links on its own network** (Shibli TV 0.4+). `channels.json` therefore also carries
   "unverified" links (`"unverified": true`, `x: 1` in channels.min.json): their server did not answer from the build
   network, but it may answer inside another ISP. Channels with only unverified links are numbered from 5001 until a build
   confirms them. `playlist.m3u` (for ordinary IPTV players) contains tested links only.
2. **This PC** (`update.ps1`, optional): the full test from a Bangladeshi network.
   It refreshes the 7-day stamps and removes links that really died.

```powershell
schtasks /Create /TN "BDIX Playlist Update" /SC HOURLY /MO 6 /TR "powershell -NoProfile -ExecutionPolicy Bypass -File \"E:\Business Projects\BDIX IPTV\my-bdix-playlist\update.ps1\""
```

Player URL once pushed to GitHub:

```
https://raw.githubusercontent.com/<github-user>/<repo-name>/main/playlist.m3u
```
