# Design brief: live TV app for Android phone + Android TV

Design a high-fidelity, ultra-modern UI for a personal live-TV streaming app. It runs on an **Android phone** and an **Android TV** (controlled with a standard TV remote: D-pad, OK, Back, and sometimes Channel +/- and number keys). One person and their family use it at home in Bangladesh. There is no login, no ads, no payments.

I want a design I can hand to a developer to build in **Kotlin + Jetpack Compose (Compose for TV / tv-material3 on TV, Material 3 on phone) with Media3 ExoPlayer**. Keep every component realistic to build with those.

---

## 1. What the app does

- On launch it downloads a channel list (JSON, ~2,000 live channels) from a fixed URL, caches it, and refreshes it in the background every few hours. The user never types a URL.
- Every channel has a **name, logo (may be missing), category, and 1-5 stream links** ranked from smoothest to slowest.
- Playback always uses the best link. If it stalls or errors, the app **silently switches to the next link** within a couple of seconds. The user should barely notice, apart from a small, polite indicator.
- The big priority: **switching channels must be instant and must never require going back to a list screen.**

### Data the UI can show (and nothing else)

```
channel: name, logo URL (optional), category, tvgId (optional)
stream:  type (HLS / DASH / direct), smooth (true/false), fits-slow-internet (true/false),
         quality levels (resolution + bitrate, e.g. 480p 900 kbps, 720p 1.5 Mbps, 1080p 3.5 Mbps)
list:    last updated time, list of categories
```

There is **no EPG / programme guide data**. Don't design "now playing: show name" or timelines. Things like favorites, recently watched, and the last channel are stored locally on the device.

Categories, in this order: Live Events, Bangla, Bangla News, Sports, Indian Bangla, Hindi, English, Movies, News, Kids, Documentary, Music, Religious, Radio, Others.

Channel names are mostly English, but **some are in Bangla script** and the UI should support Bangla text cleanly (pair a Latin font with Noto Sans Bengali or Hind Siliguri).

### Hard constraint: cheap TV boxes and slow internet

Most viewers use **budget Android TV boxes**: Android 7-9 (some Android 5-6) that never get updates, 1-2 GB RAM, weak GPUs, **2.4 GHz Wi-Fi only**, and home broadband as slow as **~2 Mbps**. The app must feel smooth there, so the design must:

- **Not depend on live background blur.** Real-time blur only works on Android 12+. Every "glass" surface needs a version made of a translucent dark scrim + subtle gradient/border that looks just as premium without blur. Design that version as the default and treat blur as an optional enhancement.
- **Stay light:** few layered shadows, no large animated backgrounds, no auto-playing video in lists. The TV Home live preview must be switchable off, and should be off by default when Data saver is on.
- **Show something instantly:** the app opens straight to the cached channel list, with no blocking spinner. Logos fade in over the monogram tile when they arrive. Show "Updating..." quietly if a new list is downloading.
- **Make picture quality visible and controllable:**
  - a small resolution badge (SD / HD / FHD, or "720p") in the channel banner
  - a **Quality** option in the player's right panel and in Settings: **Auto (recommended)**, **Data saver** (caps at ~480p, for 2 Mbps lines), **Best quality**
  - **Auto** always aims for the sharpest picture the connection can hold *right now*: it starts fast at a modest quality, climbs to HD/Full HD within seconds when the network is good, and steps down instead of freezing when it weakens. 2 Mbps is the floor it must survive, not a cap.
  - quality changes are mostly silent. At most a brief, subtle badge change (e.g. "HD" fading in when it climbs to 720p+). If it has to drop because the connection is weak, show a small calm hint like "Lower quality to keep playing". Never a modal.
- **Show the connection state** in one simple glanceable way (e.g. a 3-bar signal icon, Smooth / OK / Weak), not technical numbers. Numbers (kbps, link source) live only in an "advanced info" view.

---

## 2. Screens to design

Design every screen for **both** form factors:
- **TV:** 1920x1080, 10-foot UI, overscan-safe margins (~48 px), everything reachable by D-pad, **with a clearly visible focus state on every focusable element** (this is the most important part of TV design. Show focused and unfocused versions).
- **Phone:** 390x844 portrait, plus the player in landscape.

### a) Splash / first sync
App logo, short "Getting channels..." state. Also design the **offline / list failed to load** state that falls back to the cached list ("Showing channels from 3 hours ago").

### b) Home
- Hero area: the **last watched channel** with a big "Continue watching" action. On TV, playback can start muted behind the hero as a live preview (show how this looks).
- Rows: Favorites, Recently watched, Live Events (if any), then one row per category.
- Channel card: logo on a tidy tile (logos are inconsistent in size, colour and background, so design a container that makes any logo look good), name, small "HD" badge if relevant, and a subtle indicator if the channel's best link is not "smooth".
- **Missing-logo fallback:** a generated monogram tile (initials + colour from the name) that looks intentional, not broken.

### c) Category / All channels
A grid (TV) and a list or grid (phone) of one category, with a category switcher (side rail on TV, chips or tabs on phone). Show a long list (100+ items) state.

### d) Search
On TV, design a search that works with the on-screen keyboard **and** voice. Results update as you type. On phone, a standard search bar.

### e) Player: the most important screen
Full-screen video. Design these overlay states:

1. **Clean playback:** nothing on screen.
2. **Channel banner** (appears for ~4 s on channel change or OK press): logo, channel name, category, channel number in its list, a "LIVE" tag, connection quality (Smooth / OK / Weak), and which link is in use ("Link 1 of 3").
3. **Quick channel switcher, without leaving the player.** On TV, pressing **Left** (or OK when the banner is visible) slides in a translucent side panel over the video:
   - a vertical list of channels in the current category, with the playing channel highlighted,
   - a column of categories on the far left to jump between them,
   - moving focus previews the name/logo. Pressing OK switches, and the video keeps playing behind the panel until then.
   On phone, the same thing as a bottom sheet / swipe-up panel.
4. **Zapping feedback:** design what appears when the user presses **Up/Down or Channel +/-** to go straight to the previous/next channel. The user can press several times quickly and sees the channel names flick by before playback starts on the one they stop on.
5. **Number entry:** typing "1", "2", "5" on the remote shows a small "125" box in a corner, then tunes to channel 125.
6. **Buffering:** a minimal, elegant loader, not a big spinner.
7. **Auto-switching link:** a small toast-like pill, e.g. "Weak signal - switched to backup link". Never a modal.
8. **All links failed:** a calm error card with "Try again" and "Next channel" buttons, both focusable. The app should never trap the user.
9. **Right panel / info:** link list for this channel (Link 1, 2, 3 with Smooth/OK/Weak and their best resolution), a manual "Switch link" option, **Quality (Auto / Data saver / Best, plus specific resolutions when available)**, add/remove favorite, aspect ratio (Fit / Fill / Zoom).
10. **Radio channels:** an audio-only layout (big logo, subtle animated visualizer, name), since there's no video.

**Remote control map (show it as a one-page reference sheet in the design):**

| Key | In player |
|---|---|
| Up / Down, Channel +/- | previous / next channel in current category (instant zap) |
| Left | open quick channel switcher panel |
| Right | open info / links panel |
| OK | show channel banner; second press opens switcher |
| Number keys | direct channel number |
| Back | close any panel. With nothing open: first press shows "Press back again to exit player", second press returns to Home |
| Long-press OK | add/remove favorite |

On phone the gestures are: swipe up/down on video = next/previous channel, tap = banner + controls, swipe from left edge = switcher, double-tap = favorite.

### f) Favorites management
Reorder favorites (TV: select an item, then move it with D-pad; phone: drag handles).

### g) Settings (small)
Refresh channel list now (with "Last updated 2 h ago - 2,058 channels"), autoplay the last channel on app start (toggle), hide categories, default category, video quality (Auto / Data saver / Best quality), live preview on Home (on/off), clear cache, about.

### h) Onboarding (TV, one screen)
A single "How to use your remote" screen shown on first launch, reusing the remote map visual.

---

## 3. Visual direction

- It must look premium **without** blur effects (see the hardware constraint in section 1).
- **Ultra-modern, premium, cinematic.** Dark-first (TV is watched in dark rooms), deep near-black backgrounds, glassy translucent overlays over video, soft depth, generous spacing, large confident typography.
- One vibrant accent colour (propose 2-3 options; something that feels lively and local without being a flag cliché). Use it sparingly: focus rings, live tags, active states.
- **TV focus language:** the focused card scales up ~8-10%, lifts with a glow/shadow, and gets an accent border. Neighbouring cards stay calm. It must be visible from 3 metres away.
- Motion: quick and purposeful (150-250 ms). Panels slide over the video, and the zap name ticker animates. Specify durations and easing.
- Readability on TV: minimum ~24 px body text at 1080p, high contrast. Meet WCAG AA contrast on overlays over bright video (use scrims).
- Optional light theme for phone only.
- App name and logo: suggest 3 short name ideas and a simple icon (I don't have one yet). Include the Android TV banner (320x180) and launcher icon.

---

## 4. What I need back

1. High-fidelity mockups of every screen and state above, for TV and phone.
2. Focused/unfocused states for every TV component.
3. A small **design system**: colour tokens, type scale (Latin + Bangla), spacing, corner radii, elevation/glass, focus styles, motion tokens, all named so they map 1:1 to Compose theme values.
4. Component sheet: channel card, monogram fallback, category chip/rail item, banner, switcher panel row, toast pill, error card, settings row, number-entry box.
5. The remote-control map as a visual.
6. Short notes on any interaction that isn't obvious from the static frames.

Things to avoid: login/sign-up screens, subscription or paywall UI, EPG timelines, "now playing programme" text, ads, and any real broadcaster's branding in the app chrome. Channel logos only appear inside channel tiles.
