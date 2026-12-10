# Handover: Live TV app (Android TV + phone)

You are building a personal live-TV app from a finished design. Read this whole file once before you write any code, then work through the phases in order. Everything you need is in this folder:

| Path | What it is |
|---|---|
| `HANDOVER.md` | This file. The source of truth for behaviour, sizes and build order. |
| `reference/*.png` | Pixel references rendered from the design at 1:1. TV boards are 1920×1080 px. |
| `design-source/*.dc.html` | The design's source. Every colour, size, radius and gap is in the inline `style=""` attributes, and the prototypes' behaviour is in the `<script>` at the bottom. Read them as a spec: open them in a text editor, don't try to run them. |
| `../design-prompt.md` | The owner's original brief. If this file and the brief disagree, **this file wins**. |
| `../../channels.json` | The real channel list (1.6 MB). Never print it whole: use `head -c`, `jq` or a short script. |

The live design canvas (for the owner, not required for you): https://claude.ai/artifact/1MTCa7WoVAp9yPKtXrNfj8

---

## 0. Working rules (read first)

1. **Work strictly one step at a time.** Do not run subagents, parallel agents or parallel tasks. Finish a step, verify it, commit it, write one line in `PROGRESS.md`, then start the next step.
2. **Be frugal with tokens.**
   - Never print large files. That means `channels.json`, `tested.json`, `playlist.m3u`, build logs and Gradle output. Read only the slice you need (`head`, `grep`, `jq`, `tail -n 40`).
   - Run Gradle with `--quiet` (or `-q`) and only show the last ~40 lines on failure.
   - Don't re-read a file you've just written. Don't re-read this handover top to bottom: jump to the section you need.
   - Keep your messages short. No long plans, no recaps.
3. **Keep a `PROGRESS.md`** in the app root. After each step add one line: step id, what's done, and the commit hash. If you are interrupted, resume from the last line.
4. **Commit after every step** with a short message (`git add -A && git commit -m "P2.3 switcher panel"`).
5. **If you're blocked** (missing SDK, a decision only the owner can make), write the question at the top of `PROGRESS.md` under `## Questions for owner`. Pick the most sensible default, note it, and keep going. Don't stop the night's work for something non-blocking.
6. **Don't invent features.** There is no EPG/programme data, no login, no ads and no payments. Don't add screens that aren't listed here.

---

## 1. Project setup

- **Location:** create the app at `E:\Business Projects\BDIX IPTV\live-tv-app\`, a sibling of `my-bdix-playlist`, as its own git repo. Don't put Android code inside `my-bdix-playlist`.
- **Toolchain:** Kotlin 2.x, AGP 8.x, JDK 17, Gradle version catalog. Use the current stable AndroidX versions: Compose BOM, `androidx.tv:tv-material` (tv-material3), Material 3, Media3 (`media3-exoplayer`, `-exoplayer-hls`, `-exoplayer-dash`, `-ui` only if needed), Coil 2/3 for logos, kotlinx-serialization, DataStore, WorkManager.
- **SDK levels:** `minSdk 21` (some boxes run Android 5–6), `targetSdk` and `compileSdk` = latest stable.
- **Package:** `app.livetv` (placeholder; the owner will rename it). **App name:** `Live TV` (placeholder) in `strings.xml`.
- **One APK for both devices:** a single `:app` module.
  - The manifest has a `LEANBACK_LAUNCHER` and a normal `LAUNCHER` activity filter.
  - Declare `uses-feature android.software.leanback required=false` and `android.hardware.touchscreen required=false`.
  - Choose the TV UI or the phone UI at runtime with `UiModeManager.currentModeType == UI_MODE_TYPE_TELEVISION`.
- **Packages:**
  - `data/`: models, repository, cache
  - `player/`: ExoPlayer wrapper and link failover
  - `ui/theme/`: all tokens below
  - `ui/tv/`, `ui/phone/`, `ui/common/`
- **Release build:** R8 on, a baseline profile (P6), no debug-only libraries in release.
- **Fonts:** bundle Manrope (variable, or the 400/500/600/700/800 statics) and Noto Sans Bengali (400/500/600/700) as `res/font`. Both are OFL-licensed and available from Google Fonts or the `@fontsource` npm packages. Never load fonts over the network.

---

## 2. Data

### 2.1 Source

- The JSON has the shape of `../../channels.json`: `{ updated, categories[], channels[] }`.
- Each channel is `{ id, name, category, logo, tvgId, streams[] }`.
- Each stream is `{ url, headers{}, kodiprops[], type: "hls"|"dash"|"direct", smooth, speedKbps, bitrateKbps, startMs, source }`.
- Model **every** field, including `headers` and `kodiprops`. DASH streams can carry ClearKey DRM in `kodiprops`, so parse `inputstream.adaptive.license_type` / `license_key` and configure Media3 ClearKey. Pass `headers` (User-Agent, Referer and so on) to the `DataSource.Factory` per stream.
- Remote URL: a `CHANNELS_URL` constant in `BuildConfig`. The owner hasn't published it yet. Use `https://raw.githubusercontent.com/OWNER/REPO/main/channels.json` as a placeholder and add it to *Questions for owner*.
- **Bundle a snapshot** of `channels.json` in `assets/` so the very first launch works offline. Gzip it in the build if you like.

### 2.2 Caching and refresh

- On launch, read the cached list (DataStore or a file in `filesDir`), falling back to the bundled asset. Show it **immediately**, with no blocking spinner.
- Then refresh in the background. Use OkHttp with ETag/If-Modified-Since, a 20 s timeout and a 2 MB+ body.
- While refreshing, show a quiet "Updating…" label (Home header on TV, the subtitle under "Home" on phone).
- If the refresh fails, keep the cached list and show "Showing channels from 3 hours ago" (relative time from the cached `updated`).
- Schedule a periodic refresh with WorkManager every 6 h on any network.

### 2.3 Derived values (decided with the owner)

- **Global channel number:** 1…N in **category order** (the `categories` array order), then JSON order within each category. Live Events comes first, so Bangla News is 85–100 today. Numbers can change when the list refreshes, which is accepted.
- **Zap wrap:** Up/Down/Ch± move within the **current category** and **wrap** from last to first.
- **"Not smooth" indicator:** shown when `streams[0].smooth == false`.
- **"Fits slow internet":** the field doesn't exist. Derive it as `smooth && bitrateKbps in 1..1500`. Used only in the advanced info view.
- **HD badge in lists:** `bitrateKbps >= 1500 || name contains "HD"`. In the player, the resolution badge comes from the **actual video track** (`Format.height`: <720 → `SD`, 720–1079 → `HD`, ≥1080 → `FHD`, shown as e.g. `720p HD`).
- **Monogram (missing or loading logo):**
  - Initials: the first letter of the first two words, after stripping non-alphanumerics, in upper case.
  - Colour: `GRADIENTS[hash(name) % 8]`, where `hash` is the Java-style `x = x*31 + char` (unsigned 32-bit). The gradient list is in §3.1.
  - The logo fades in over the monogram (180 ms) once Coil loads it.
  - Logo tile: the logo is drawn with `ContentScale.Fit` and 12% padding on a neutral `#1B1E25` tile.
- **Favorites, recent (last 8) and last channel:** stored in DataStore by channel `id`, not by number.

---

## 3. Design tokens (`ui/theme/`)

**TV unit rule:** the TV frames are 1920×1080 px, and Compose for TV renders them as 960×540 dp, so **every TV px value in the references ÷ 2 = dp/sp**. Phone references are already in dp (390×844 frame). Name the Kotlin tokens exactly as below so they map 1:1.

### 3.1 Colours (`LtvColors`)

| Token | Value | Material 3 role / use |
|---|---|---|
| bg.base | `#08090C` | background |
| surface.1 | `#111318` | surface |
| surface.2 | `#181B22` | surfaceContainer |
| surface.3 | `#20242D` | surfaceContainerHigh, unfocused button |
| surface.focus | `#232833` | focused row fill |
| outline | `#2A2F3A` | outlineVariant, dividers, key caps `#3A404D` |
| text.primary | `#F4F5F7` | onSurface |
| text.secondary | `#B4B9C4` | onSurfaceVariant |
| text.tertiary | `#8A909C` | captions, counts |
| text.row | `#D5D8DF` | unfocused list names |
| accent | `#FFB23F` (Marigold) | primary: focus rings, LIVE tag, active states **only** |
| on.accent | `#1B1204` | onPrimary |
| accent.glow | accent @ 35% | focus glow |
| accent.tint | accent @ 10–12% | playing row, selected category background |
| signal.smooth | `#5BE49B` | 3 bars |
| signal.ok | `#8EC5FF` | 2 bars |
| signal.weak | `#FF8A70` | 1 bar, "May buffer" |
| signal.off | `#3A404D` | unlit bars |
| scrim.panel | `#0C0D11` @ 90% | glass panel fill |
| scrim.edge | `#08090C` 92% → 78% at 55% → 0% | horizontal video-edge scrim behind side panels |
| scrim.bottom | `#08090C` 95% → 85% at 45% → 0%, 520 px tall | behind the banner |
| hairline | white @ 9% | glass border 1 px |
| highlight | white @ 5–6% → 0% at 30–40% height | top highlight inside glass |

- **Accent alternatives** (the owner may switch): Rickshaw pink `#FF4F8B` / on `#22050F`, Monsoon cyan `#36D6E7` / on `#03191C`. Keep the accent as **one token** so switching is a one-line change.
- **Monogram gradients** (160°, light → dark), in this order:
  `#3B5BA8→#22356B`, `#B0543A→#6E2B1C`, `#2F8A73→#18493D`, `#7A4FB0→#432A66`, `#A8823B→#5E4520`, `#B03F6A→#62213A`, `#3D8AA8→#1F4A5C`, `#5E6B85→#323A4A`. Initials are white @ 92%, weight 800.

### 3.2 Type (`LtvType`): Manrope for Latin, Noto Sans Bengali as fallback

Bangla text gets line height ×1.15 and weight capped at 600. Use tabular numerals (`fontFeatureSettings = "tnum"`) for channel numbers.

| Token | TV px → sp | Phone sp | Weight | Tracking |
|---|---|---|---|---|
| display | 64 → 32 | 32 | 800 | −2% |
| headline | 48 → 24 | 26 | 800 | −1% |
| title.large | 36 → 18 | 20 | 700 | 0 |
| title | 30 → 15 | 17 | 700 | 0 |
| body | 26 → 13 | 15 | 500 | 0 |
| label | 24 → 12 | 13 | 700 | +4% (uppercase eyebrows +12%) |
| numeral | 28 → 14 | 15 | 700 | tnum |

**The minimum TV text is 24 px (12 sp).** The only exception is badge/keycap text at 20–22 px.

### 3.3 Spacing, shape, elevation

- **Spacing (dp):** xs 4, s 8, m 12, l 16, xl 24 (**TV overscan-safe margin**: nothing focusable or textual closer than 24 dp to the screen edge), 2xl 32. TV row height 40 dp; TV card 120×75 dp.
- **Radius (dp):** xs 4, s 6, m 8 (cards, rows), l 12 (glass panels, error card), pill 50%.
- **Elevation:** no stacked shadows. Depth comes from surface steps plus the hairline. The **only** shadow is on the focused item: `0 9dp 20dp black@60–70%`.
- **Glass without blur (default everywhere):**
  ```kotlin
  Modifier.background(Brush.verticalGradient(0f to White.copy(.05f), .35f to Transparent))
          .background(Color(0xE60C0D11))
          .border(1.dp/2 /*TV: 1px*/, White.copy(.09f), shape)
  ```
  Optional blur (`Modifier.blur`/RenderEffect) is allowed **only** on API 31+, **off** when Data saver is on, and **off** when `ActivityManager.memoryClass` suggests under 3 GB RAM. Don't build it until everything else is done (P7).

### 3.4 Focus (TV): the most important visual rule

- **Card:** `focusedScale 1.08f`. Focus ring = a **2 dp dark gap ring (`#08090C`) then a 1.5 dp accent ring**, plus the shadow and an accent glow (35%, 20 dp). The name under the card goes from text.secondary/600 to text.primary/700. Neighbours don't change.
  - tv-material3: `CardDefaults.scale/border/glow`.
  - **Glow fallback:** coloured shadows are ignored below Android 9, so on API < 28 draw the glow as a radial-gradient `drawBehind`.
- **Row** (switcher, settings, info): fill surface.focus, 1.5 dp accent ring, scale **1.03** (1.02 in the info panel), name weight 700.
- **Button:** unfocused fill surface.3 with text.primary. Focused fill **accent** with on.accent text, scale 1.06, shadow.
- **Category rail item:** idle text.secondary/500. **Selected** (current, not focused) = accent text, an 8 px accent dot and accent.tint fill. **Focused** = surface.focus fill, 1.5 dp accent ring, text.primary.
- **Every** focusable TV element has a visibly different focused state. Check this in the screenshot tests (P5).

### 3.5 Motion (`LtvMotion`)

Animate only alpha, translation and scale (graphicsLayer). Never animate layout size or backgrounds.

| Token | Value | Use |
|---|---|---|
| focus | 150 ms, FastOutSlowIn (0.4,0,0.2,1) | focus scale/ring |
| panelIn | 220 ms, emphasized decel (0.05,0.7,0.1,1); slide 32 dp + fade | switcher (from left), info (from right), sheets (from bottom) |
| panelOut | 160 ms, emphasized accel (0.3,0,0.8,0.15) | panels leaving |
| banner | 200 ms in (rise 12 dp + fade), **4 s hold**, any key resets the hold | channel banner |
| zapTick | 90 ms; the new name slides up 50–60% + fades in | zap ticker |
| zapCommit | 600 ms after the **last** zap key press → tune | zapping |
| numberCommit | 1.5 s after the last digit → tune; OK tunes at once; max 4 digits | number entry |
| logoFade | 180 ms crossfade | Coil |
| toast | 200 ms fade, 3 s hold, one at a time (a new one replaces the old) | status pill |
| exitHint | 2.5 s | "Press back again…" |

---

## 4. Screens. Pixel references and specs

Build each screen to match its reference PNG at 1:1 (TV) and the source `.dc.html`. Where a value isn't listed here, **read it from the inline styles** in `design-source/`. TV px ÷ 2 = dp.

### 4.1 TV Player (designed, highest priority)

The references are `02-tv-player-switcher.png`, `03-tv-player-banner.png` and `04-tv-prototype-clean-playback.png`. All behaviour is in the `<script>` of `design-source/TV-Prototype.dc.html`; port the `press()`, `zap()`, `tune()`, `swKey()`, `infoKey()` and `homeKey()` logic as a state machine (a ViewModel with a sealed `Overlay` state).

The video is a `PlayerSurface` (or `AndroidView` with `SurfaceView`, **not** TextureView, for performance) filling the screen. These are the overlay states:

1. **Clean playback:** nothing on screen.
2. **Channel banner** (`03`):
   - Bottom scrim 520 px.
   - Content at left/right/bottom 48 px (24 dp).
   - Logo tile 208×130 px, radius 16 px.
   - Top line: number (30 px, 800, accent), LIVE tag (accent fill, 36 px tall, 22 px/800, on.accent, radius 8 px), category (26 px/600, text.secondary).
   - Name: 64 px/800, ellipsis.
   - Meta line (24 px/600, gap 24 px): resolution badge (1.5 px border `#8A909C`, radius 6 px, 22 px/800), signal bars with Smooth/OK/Weak, `Link 1 of 3`, ♥ Favorite if favorited.
   - Right side: previous (▲) and next (▼) channel names with keycaps.
   - Bottom line: a 4 px progress track that counts down the 4 s hold (accent fill, `rgba(255,255,255,.12)` track), plus the hints "OK Channel list · ▶ Info & links · HOLD OK Favorite".
   - It appears on tune and on OK.
3. **Quick channel switcher** (`02`):
   - The edge scrim covers 1480 px; the panel is 1080 px wide (540 dp), full height, glass, with padding 48/40/48/48 px.
   - **Categories column:** 300 px wide with a right hairline. The header "CATEGORIES" is 22 px/700, +12% tracking. Items are 52 px tall with a 12 px radius: name 26 px plus a right-aligned count (24 px, tertiary).
   - **Channel column:** header with the category name (40 px/800), "16 channels · 85–100" (24 px, tertiary) and position "11 of 16" on the right.
   - **Rows:** 80 px tall, 4 px gap, 16 px radius.
     - Number: 52–76 px wide, 28 px/700, tertiary.
     - Logo tile: 96×60 px, radius 10 px.
     - Name: 28 px/600, `#D5D8DF`.
     - Meta: 22 px, HD badge, "2 links", and "May buffer" in signal.weak when not smooth.
     - The playing row has accent.tint fill, an accent number and "▮▮ Playing" on the right.
     - The focused row shows the OK keycap plus "Watch".
   - Show 9 rows in a window around focus, with a fade at the top. Footer hints: "▲▼ Browse · ◀ Categories · BACK Close".
   - Top-right over the video: a pill with LIVE, the playing number and name, and the signal.
   - **Video keeps playing behind the panel.** OK on a row tunes and closes the panel. Moving focus doesn't tune.
   - On open, focus is on the playing channel in its category. In the categories column, Up/Down changes the previewed list (focus resets to index 0, or to the playing index for the playing category); Right or OK goes back to the list.
4. **Zap ticker:**
   - A glass card at bottom-left, 820 px wide, padding 28/32 px, over a 420 px bottom scrim.
   - Three lines: previous number and name (24 px, tertiary), current (logo 112×70 px, number 40 px/800 accent, name 48 px/800), next (24 px, tertiary). Under them: "Stop pressing to tune · {category}".
   - Each key press animates the current line (zapTick). Tune 600 ms after the last press.
   - The banner is hidden while zapping. OK while zapping tunes at once.
5. **Number entry:**
   - Top-right glass box, 300 px wide: "CHANNEL" eyebrow, digits at 80 px/800 with an accent `_` caret, and a preview of the matching channel name below (or "No such channel" if the number is over the max).
   - Tune after 1.5 s or on OK. Back clears it.
   - If the channel doesn't exist, close the box and show the toast "No channel 3000. Channels go up to 2,058".
6. **Buffering:**
   - The frame dims to bg @ 92%. Centred: the logo tile (176×110 px), the name (36 px/700), and three 14 px accent dots pulsing (1 s cycle, 0.15 s stagger).
   - **No large spinner.**
   - Show it only after 300 ms of buffering, so quick re-buffers don't flash.
7. **Toast pill** (auto link switch, quality drop, favorites): top-centre, 48 px from the top, 64 px tall, glass, 26 px/600, with a 10 px accent dot. Texts:
   - "Weak signal · switched to backup link"
   - "Lower quality to keep playing"
   - "Added to Favorites" / "Removed from Favorites"
   - "Switched to link 2"
8. **All links failed:**
   - Full scrim at bg @ 88%. Centred card 820 px wide, padding 48 px, radius 28 px, surface.1 with highlight and hairline.
   - Content: a dimmed logo plus "97 · Bangla News", the title "{name} isn't playing right now" (44 px/800), body text (26 px, secondary): "All 3 of its links failed. This usually fixes itself within a few minutes. You can try again or watch the next channel."
   - Buttons: **Try again** and **Next channel**, both focusable, Left/Right moves between them.
   - Up/Down still zaps, and Back goes to Home. **Never trap the user.**
9. **Info / links panel** (right side):
   - The edge scrim mirrors the switcher's. The panel is 720 px wide on the right, glass.
   - Header: logo, name (36 px/800), and "97 · Bangla News · 720p HD".
   - Section eyebrows: LINKS, PICTURE, CHANNEL.
   - Rows are 68 px tall:
     - `Link n · Smooth|OK|Weak` with signal bars, and on the right either "In use" (accent) or that link's best resolution. OK switches link, buffers, then shows the toast.
     - **Quality**: Auto (recommended) / Data saver / Best quality, plus 1080p/720p/480p (or 480p/360p for SD channels). OK, Left and Right cycle through them.
     - **Aspect ratio**: Fit / Fill / Zoom, the same way. Map to `RESIZE_MODE_FIT` / `FILL` / `ZOOM`.
     - **Add to/Remove from Favorites.**
     - **Advanced info**: shows a monospace box with stream type, current resolution, measured bitrate (kbps), `Link n of N`, the source host, buffer seconds and dropped frames. **Numbers appear only here.**
   - Footer: "▲▼ Move · OK Select · ◀▶ Change value · BACK Close".
10. **Radio:**
    - No video. Vertical gradient `#16111F → #0B0A10 → #08090C`.
    - Centred: a 320×200 px logo tile (radius 28 px), the name (56 px/800), "Radio · audio only" (26 px, secondary), and 24 accent bars (10 px wide, 96 px max) animating `scaleY` 0.25↔1 with staggered durations of 0.7–1.2 s. This is a decorative visualizer, not real FFT.
    - The banner, switcher and info panel work as normal.
11. **Exit hint:** with nothing open, the first Back shows a bottom-centre pill, "BACK  Press back again to exit the player". A second Back within 2.5 s goes Home.

**Remote map (TV player):**

| Key | Action |
|---|---|
| Up / Ch− | previous channel in category (zap, wraps) |
| Down / Ch+ | next channel in category (zap, wraps) |
| Left | open switcher |
| Right | open info/links panel |
| OK | show banner; OK while banner visible → open switcher |
| 0–9 | number entry |
| Back | close the open panel/banner/number box; otherwise the exit hint, then Home |
| Long-press OK | toggle favorite (+ toast) |

Handle `KEYCODE_CHANNEL_UP/DOWN`, `KEYCODE_0..9`, `KEYCODE_NUMPAD_*`, `DPAD_*`, `DPAD_CENTER`/`ENTER`, `BACK`, `MEDIA_PLAY_PAUSE` (ignore, it's live) and `PROG_*` (ignore). Detect a long press with `event.isLongPress` or a 500 ms threshold.

### 4.2 Phone player and phone Home (designed)

The reference is `05-phone-prototype-home.png`. All behaviour and sizes are in `design-source/Phone-Prototype.dc.html`; its values are already dp.

**Phone Home:**
- Header: "Home" (26 sp/800), with "2,058 channels · updated 2 h ago" below (12 sp, tertiary). Search and Settings icon buttons, 44 dp.
- Continue-watching card: 200 dp tall, radius 20 dp, snapshot scene with bottom scrim, 52 dp accent play button.
- Favorites and Recently watched rows: 112×70 dp tiles, radius 12 dp, name 13 sp.
- Category chips: 36 dp tall, pill. Selected = accent fill with on.accent text.
- Channel list rows: 64 dp tall, number, 64×40 dp tile, name 16 sp/600, meta 12 sp.

**Phone player, portrait:**
- App bar 56 dp: back button, category name, info button.
- Video 16:9 (219 dp at 390 dp width).
- Info strip: tile, name (20 sp/800), "97 · Bangla News", and a 44 dp favorite button.
- Chips row: LIVE, resolution badge, signal, `Link n of N`.
- Then "{category} · N channels" with an "All categories" button, followed by the category list (60 dp rows; the playing row has an accent tint and "Playing").

**Phone player, landscape:** the video fills the screen. A tap shows the overlay: top row with LIVE, channel-list, rotate and info buttons; bottom row with tile, number and name (18 sp/800), resolution, signal and link.

**Gestures on the video:** single tap toggles the banner (wait 300 ms to rule out a double tap). Double tap toggles favorite. A vertical swipe over 12% of the height changes channel: swipe up = **next**, swipe down = previous, with the zap ticker. A swipe right that starts in the left 10% opens the switcher.

**Phone sheets:**
- Portrait: a bottom sheet from 22% of the height, radius 24 dp, with a drag handle (use `ModalBottomSheet`).
- Landscape: a side panel 360 dp wide, the switcher from the left and info from the right.
- The switcher has category chips and a channel list. The info sheet has links, quality chips, aspect segmented buttons and Advanced info.

**Phone states:** buffering, toast (bottom pill), error (in-video card) and radio work the same as on TV, at phone sizes.

### 4.3 TV Home (partly designed: hero and rows are in the TV prototype's `isHome` branch)

- **Hero:** the top 600 px.
  - A **live muted preview** of the last channel plays behind it, at the lowest variant. It's switchable in Settings and **off by default when Data saver is on**. When it's off, show a still bg.base with the edge scrim.
  - Left scrim 95%→0% by 75% of the width.
  - Text block at left 96 px, top 120 px: eyebrow "CONTINUE WATCHING" (24 px/700, accent), name (80 px/800, one line, ellipsis), "LIVE · 97 · Bangla News", and buttons **▶ Continue watching** and **All channels** (76 px tall, pill).
  - Top-right pill: "Live preview · muted".
- **Rows** start at y 548 px, with a 30 px/700 title. Cards are 240×150 px with a 28 px gap, and the card name is 24 px below the tile. Row order: Favorites, Recently watched, Live Events (only if not empty), then one row per category in category order.
- Cards: an HD badge top-right, and a 12 px signal.weak dot bottom-left when not smooth.
- Use `TvLazyColumn`/`TvLazyRow` (or `LazyColumn` with focus restorers) so focus is remembered per row and the focused row scrolls to stay visible. **No autoplay video inside cards.**

### 4.4 Spec-only screens (no mockup yet; the owner will review)

Build these from the tokens and components above, keeping layouts plain and consistent with the designed screens. Put a `// SPEC-ONLY` comment at the top of each composable so they're easy to find for the design pass.

1. **Splash / first sync:**
   - bg.base, a centred app mark (P5 icon) and "Getting channels…" (body, secondary), with the three-dot loader.
   - Shown **only** on the first launch when there's no cache and the bundled asset failed to load (rare).
   - Failure state: "Showing channels from 3 hours ago" as a toast on Home, or if there's no list at all, a card with **Try again**.
2. **Category / All channels:**
   - TV: a left rail (300 px, the same item style as the switcher categories) and a grid of channel cards, 5 columns, 240×150 px cards, 28 px gaps, padding 48 px.
   - Phone: a chips row plus a list (the Home list row style).
   - Must stay smooth with 350 items: use lazy grids with stable `key = channel.id`.
3. **Search:**
   - TV: a search field on top (focus it, then the system IME on-screen keyboard), a mic button (`RecognizerIntent.ACTION_RECOGNIZE_SPEECH`, hidden if it can't be resolved), and a results grid that updates as you type (150 ms debounce; case- and diacritic-insensitive; matches name, category and number).
   - Phone: a standard Material 3 `SearchBar`.
4. **Favorites management:**
   - TV: a grid of favorites. OK on a card enters "move" mode (the card lifts with an accent ring plus arrows), the D-pad moves it, OK drops it, Back cancels.
   - Phone: a list with drag handles (reorderable LazyColumn) and swipe to remove.
5. **Settings** (TV: the row style from §3.4 in a single 1080 px-wide column; phone: a standard list):
   - Refresh channel list now, with the subtitle "Last updated 2 h ago · 2,058 channels"
   - Autoplay last channel on start (toggle)
   - Hide categories (multi-select)
   - Default category
   - Video quality: Auto / Data saver / Best quality
   - Live preview on Home (toggle)
   - Clear cache
   - About (version, list date)
6. **Onboarding (TV, first launch only):** one screen, "How to use your remote", showing the remote map from §4.1 as a drawn remote (copy the remote layout from the TV prototype's right column) with labels, and a single **Got it** button.
7. **Launcher icon and TV banner** (temporary until the owner picks a name):
   - Adaptive icon: bg.base background; foreground of an accent play wedge plus three signal bars.
   - TV banner 320×180: the same mark plus "Live TV" in Manrope 800, text.primary, on bg.base.

---

## 5. Player behaviour (Media3)

- Use one `ExoPlayer` instance for the app's lifetime, reused across channels. `setMediaItem` on tune; don't recreate the player.
- **Track selection:**
  - Auto = default adaptive.
  - **Data saver** = `setMaxVideoSize(854, 480)` + `setMaxVideoBitrate(1_000_000)`.
  - **Best** = `setForceHighestSupportedBitrate(true)`.
  - A specific resolution = `setMaxVideoSize` / `setMinVideoSize` to that height.
- **Load control** (small RAM, live): `DefaultLoadControl` with roughly min 8 s / max 20 s buffer, 1.5 s to start and 3 s after a rebuffer. Use the live-offset defaults.
- **Link failover:**
  - Try links in order. On `onPlayerError`, or if we stay in `STATE_BUFFERING` for more than **6 s** after having played, go to the next link and show the toast "Weak signal · switched to backup link".
  - Start timeout per link: 10 s.
  - If every link fails, show the error card (§4.1-8).
  - Reset to link 1 on every new tune.
- **Quality drop hint:** if the selected video height drops below the previous one because of the bandwidth estimate (`onVideoSizeChanged` / `onTracksChanged` with a lower height while in Auto), show "Lower quality to keep playing" **once per tune**.
- **Signal level:** compare `bandwidthMeter.bitrateEstimate` with the current format bitrate.
  - ≥1.5× → Smooth
  - ≥1.0× → OK
  - otherwise → Weak
  - Also count any rebuffer in the last 30 s as Weak.
  - Update at most every 2 s.
- **DASH ClearKey and headers:** per stream (see §2.1).
- **Lifecycle:** pause/stop on `onStop`, resume the last channel on `onStart`. Audio focus is handled by Media3.

---

## 6. Performance budget (cheap Android 7–9 boxes, 1–2 GB RAM, 2 Mbps)

- No blur, no animated backgrounds, no video in lists, at most one live preview (Home hero).
- **Coil:** a memory cache of 15% of app memory, a disk cache of 50 MB, and logos decoded at display size (≤ 208×130 px TV). Use `allowHardware(false)` only if a box shows corruption.
- Lazy lists use stable keys and `contentType`. Avoid recomposing the whole screen on player ticks: keep player state in small, separately collected `StateFlow`s.
- Baseline profile and R8 in release. Target: a cold start that shows the list in under 2 s on an API 28 TV emulator.

---

## 7. Build order (phases). Do them in this order, one step at a time

| Step | Deliverable | Done when |
|---|---|---|
| P0.1 | Check the toolchain: `java -version` (17), Android SDK, `sdkmanager --list_installed` (short). Install only what's missing: platform, build-tools, emulator images **android-28 TV (x86)** and **android-34 phone**. | Gradle `help` runs |
| P0.2 | Create the project (§1), version catalog, fonts, `PROGRESS.md`, git init, first commit. | `assembleDebug` passes |
| P1.1 | Data models + kotlinx-serialization parser over the bundled `channels.json`; global numbering; derived fields (§2.3). | Unit tests pass: 2,058 channels, Bangla News = 85..100, monogram initials, hash colour index |
| P1.2 | Repository: cache → asset fallback → background refresh → WorkManager. Favorites, recent and last channel in DataStore. | Unit tests for refresh failure/success |
| P2.1 | Theme: all tokens from §3 as `LtvColors`, `LtvType`, `LtvShapes`, `LtvSpacing`, `LtvMotion`, focus modifiers. | A `ThemePreview` composable renders |
| P2.2 | Common components: ChannelTile/Monogram, SignalBars, LiveTag, ResBadge, KeyCap, GlassPanel, ToastPill. | Previews + screenshot tests |
| P3.1 | Player core: ExoPlayer wrapper, tune, headers, ClearKey, failover, signal level, quality modes. | Plays one HLS channel on the emulator; failover unit-tested with fake errors |
| P3.2 | TV player overlays §4.1, items 1–11, plus the remote map, as a state machine (ViewModel). Port the logic from `TV-Prototype.dc.html`. | Screenshot tests match `02`, `03`, `04` (§8); instrumented key tests pass |
| P3.3 | TV Home §4.3. | Focus moves through hero/rows; OK plays |
| P4.1 | Phone Home + phone player (portrait + landscape), gestures, sheets §4.2. | Matches `05`; gesture tests pass |
| P4.2 | Spec-only screens §4.4, items 1–6 (TV then phone for each). | Each reachable and focusable |
| P5 | Icons/banner, onboarding, focus-state screenshot audit of every TV component (focused + unfocused). | Every TV component has both states captured |
| P6 | Release: R8, baseline profile, signing placeholder, `assembleRelease`. | APK under ~15 MB; cold start target met on the API 28 TV emulator |
| P7 | Optional blur on API 31+ (behind a flag), a final pass on `PROGRESS.md`, a list of open questions. | — |

---

## 8. Testing and pixel matching

1. **Unit tests (JVM):** parser, numbering, zap wrap, number entry commit, failover state machine (fake player), signal thresholds, quality → track-selector parameters.
2. **Screenshot tests:** use **Roborazzi** (Robolectric, JVM, no emulator needed). Use the TV device qualifier `w960dp-h540dp-xhdpi` (renders 1920×1080 px), and for phone `w390dp-h844dp-xxhdpi`. Use a static image instead of the video surface (a solid gradient similar to the reference scene is fine). Seed the state exactly as in the references:
   - Bangla News is selected; Jamuna TV (97) is playing.
   - In the switcher, focus is on Independent TV (95), the list shows rows 90–98, Jago News 24 is "not smooth", and favorites are [97, 3, 109, 1402, 1955].
   - Compare against `reference/02…05`. Allow small differences in the video area and font anti-aliasing (≈1–2%); **chrome, positions, sizes and colours must match.**
   - Keep the comparison output small: report only a pass/fail and the diff percentage for each image.
3. **Instrumented tests** on the API 28 TV emulator:
   - Send key events (DPAD, CHANNEL_UP, digits, BACK, long-press OK) and assert the overlay state and selected channel.
   - Assert that focus is never lost: a focused node always exists.
   - Back from Home exits.
4. **Manual smoke test** on the emulator at the end:
   - Launch to a playing channel in under 2 s from cache.
   - Zap 5 times fast; only the last channel tunes.
   - Type 1-2-5.
   - Force failover by temporarily pointing link 1 to an invalid URL in a debug build.
   - Rotate the phone.
   - Write the results in `PROGRESS.md`.

When everything is done, write a short summary at the top of `PROGRESS.md`: what works, what's spec-only, test results, the open questions and where the APKs are.
