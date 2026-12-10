// Builds one merged, tested, categorized playlist from many public BD IPTV playlists.
// Every stream is tested FROM THE MACHINE RUNNING THIS SCRIPT, so run it on your home network.
//
//   node build.mjs            -> writes playlist.m3u, channels.json, report.json
//
// Requires Node 18+ (uses built-in fetch). No npm packages needed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const CFG = {
  timeoutMs: 10000,
  concurrency: 60,
  perHost: 4,
  maxPerChannel: 2,          // streams per channel in playlist.m3u (main + backup)
  maxPerChannelApp: 5,       // streams per channel in channels.json (the app fails over through these)
  lowBandwidthKbps: 1600,    // a stream "fits low bandwidth" if it has a quality level at or under this
                             // (leaves headroom on a ~2 Mbps line / weak 2.4 GHz Wi-Fi)
  smoothFactor: 1.2,         // download speed must be >= 1.2x the stream bitrate to count as smooth
  defaultUA: 'Mozilla/5.0 (Linux; Android 12; Android TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
};

// ---------------------------------------------------------------- categories
// Order here = order in the final playlist.
const CATEGORIES = ['Live Events', 'Bangla', 'Bangla News', 'Sports', 'Indian Bangla', 'Hindi', 'English',
  'Movies', 'News', 'Kids', 'Documentary', 'Music', 'Religious', 'Radio', 'Others'];

const BD_NEWS = /somoy|jamuna|independent|ekattor|71 tv|channel ?24|dbc|^news ?24$|atn news|ekhon|bangla ?vision news|desh tv news|rtv news|ntv news|channel i news|ekushey|btv news|jago news|city news|bbc bangla/i;
const INDIAN_BANGLA = /jalsha|zee bangla|colors bangla|sun bangla|aakash aath|akash aath|enterr10 bangla|sony aath|ruposhi bangla|abp ananda|ananda barta|\br ?plus\b|calcutta|kolkata|zee 24 ghanta|tv9 bangla|news18 bangla|dd bangla|sangeet bangla|klikk|hoichoi|republic bangla|zillar barta|rctv|news live bangla|news 21 bangla|amar bangla ind|biswa bangla|balurghat/i;
const BD_CARTOONS = /gopal bhar|motu patlu|doraemon|oggy|shin ?chan|nonta fonta|thakumar jhuli|tenida|ben 10|ninja hattori|nut boltu|lullu|bantul|shiva\b|pakdam|chhota bheem|tom (and|&) jerry|mr\.? bean|cartoon/i;
const FOREIGN = /telugu|tamil|kannada|malayalam|marathi|punjabi|gujarati|afrique|vitrina|chinese|japan|korea|fashion|arab|turk|urdu|pakistan|nepal|sinhala|\bru\b|russia/i;
const RELIGIOUS_NAMES = /islam|imam hussein|bhakti|bhakthi|bhajan|gurbani|krsna|krishna|hosanna|grace tv|goodness|god tv|church|ewtn|harvest tv|sandesh|divya|darshan|ahlulbayt|hadi tv|fazal|aradana|awakening|arihant|chintpurni|aastha|sanskar|satsang|ramayan|mahavir|jinvani|paras|ishwar|al ?quran|sunnah|madani|peace tv|iqra|huda/i;
const BIZ_NEWS = /cnbc|cnn|bloomberg|fox business|al jazeera|bbc world|sky news|euronews|france 24|dw\b|cgtn|nhk|abc news|cbs news|nbc news|ndtv|aaj tak|zee news|abp news|india today|times now|republic/i;
const ADULT = /adult|xxx|18\+|porn|playboy|brazzers|hustler|redlight|private tv|erotic|\bsexy?\b|vivid/i;
const JUNK = /promo|welcome|telegram|join us|contact|support us|subscribe|donate|notice|update info|test stream/i;

function classify(group, name) {
  const g = (group || '').toLowerCase(), n = (name || '').toLowerCase(), both = g + ' ' + n;
  if (/radio|\bfm\b/.test(g) || /\bfm\b|radio/.test(n)) return 'Radio';
  if (/event|live match|match ?day/.test(g)) return 'Live Events';
  if (BD_CARTOONS.test(n)) return 'Kids';
  if (BD_NEWS.test(n)) return 'Bangla News';
  if (INDIAN_BANGLA.test(n) || /indian bangla|kolkata|west bengal|ind.?bangla/.test(g)) return 'Indian Bangla';
  if (RELIGIOUS_NAMES.test(n)) return 'Religious';
  if (BIZ_NEWS.test(n)) return 'News';
  if (FOREIGN.test(n)) {
    if (/sport/.test(both)) return 'Sports';
    if (/news/.test(both)) return 'News';
    if (/movie|cinema/.test(both)) return 'Movies';
    if (/music/.test(both)) return 'Music';
    if (/kid|cartoon/.test(both)) return 'Kids';
    return 'Others';
  }
  if (/sport|cricket|football|soccer|tsports|t sports|ipl|bpl|wwe|tennis|fifa/.test(both) || /ten |sony six|star sports|ptv sports|gazi tv|willow|bein|astro cricket|sky sports|tnt sports|fox sports|espn/.test(n)) return 'Sports';
  if (/kid|cartoon|anim|junior/.test(both) || /duronto|nick|pogo|cartoon|disney|baby|jr\b|hungama|sony yay|discovery kids|da vinci/.test(n)) return 'Kids';
  if (/relig|islam|quran|peace|madani|makkah|madina|bhakti|aastha|sanskar|hajj/.test(both)) return 'Religious';
  if (/music|song|mtv|9xm|b4u music|zing|mastiii|sangeet|gaan/.test(both)) return 'Music';
  if (/docu|infotain|wildlife|educat|travel|discovery|nat ?geo|history|animal planet|science|knowledge/.test(both)) return 'Documentary';
  if (/bangla|bangladesh/.test(n) && !/news/.test(n)) return 'Bangla';
  if (/news/.test(both)) {
    if (/bangla|bangladesh|\bbd\b/.test(n) && !/india|\bind\b/.test(n)) return 'Bangla News';
    return 'News';
  }
  if (/movie|cinema|film|hbo|cinemax|\bmovies\b/.test(both)) return 'Movies';
  if (/hindi|india|bollywood|star plus|zee tv|colors|sony|sab|&tv|star bharat|dangal/.test(both)) return 'Hindi';
  if (/bangla|bangladesh|\bbd\b|bdix|akash|toffee|dhaka|deshi|ftp/.test(g) ||
      /btv|atn|ntv|rtv|channel i|channel s|bangla ?vision|deshi|ekusey|probashi|maasranga|boishakhi|banglavision|desh tv|deepto|nagorik|gazi|asian tv|ekushey|my tv|mohona|sa tv|bijoy|ananda tv|global tv|nexus|green tv|duronto/.test(n)) return 'Bangla';
  if (/english|international|usa|united states|\buk\b|entertainment|general|series/.test(g)) return 'English';
  return 'Others';
}

// ---------------------------------------------------------------- parsing
function parseHeaderBag(str) {          // "User-Agent=x&Referer=y"
  const h = {};
  for (const part of str.split('&')) {
    const i = part.indexOf('=');
    if (i > 0) h[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim().replace(/^"|"$/g, ''));
  }
  return h;
}
function normHeaders(h) {
  const out = {};
  for (const [k, v] of Object.entries(h)) {
    const lk = k.toLowerCase().replace(/^http-/, '');
    if (!v) continue;
    if (lk === 'user-agent' || lk === 'useragent') out['User-Agent'] = v;
    else if (lk === 'referer' || lk === 'referrer') out.Referer = v;
    else if (lk === 'origin') out.Origin = v;
    else if (lk === 'cookie') out.Cookie = v;
  }
  return out;
}

function parseM3U(text, source) {
  const res = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) { cur = { extinf: line, headers: {}, kodi: [] }; continue; }
    if (!cur) continue;
    if (line.startsWith('#EXTVLCOPT:')) {
      const m = line.slice(11).match(/^([\w-]+)=(.*)$/);
      if (m) Object.assign(cur.headers, normHeaders({ [m[1]]: m[2].trim() }));
      continue;
    }
    if (line.startsWith('#EXTHTTP:')) {
      try { Object.assign(cur.headers, normHeaders(JSON.parse(line.slice(9)))); } catch {}
      continue;
    }
    if (line.startsWith('#KODIPROP:')) { cur.kodi.push(line); continue; }
    if (line.startsWith('#')) continue;               // commented-out URLs, other tags
    if (!/^(https?|rtmp|rtsp):\/\//i.test(line)) { cur = null; continue; }
    let url = line;
    const pipe = url.indexOf('|');
    if (pipe > 0) { Object.assign(cur.headers, normHeaders(parseHeaderBag(url.slice(pipe + 1)))); url = url.slice(0, pipe); }
    const attr = k => (cur.extinf.match(new RegExp(k + '="([^"]*)"', 'i')) || [])[1] || '';
    const name = cur.extinf.slice(cur.extinf.lastIndexOf(',') + 1).trim();
    res.push({ name, group: attr('group-title').trim(), logo: attr('tvg-logo'), tvgId: attr('tvg-id'),
      url: url.trim(), headers: cur.headers, kodi: cur.kodi, source });
    cur = null;
  }
  return res;
}

// ---------------------------------------------------------------- probing
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hostActive = new Map();
async function withHost(url, fn) {
  let host; try { host = new URL(url).host; } catch { host = url; }
  while ((hostActive.get(host) || 0) >= CFG.perHost) await sleep(50);
  hostActive.set(host, (hostActive.get(host) || 0) + 1);
  try { return await fn(); } finally { hostActive.set(host, hostActive.get(host) - 1); }
}

async function get(url, headers, maxBytes) {
  return withHost(url, async () => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), CFG.timeoutMs);
    const t0 = Date.now();
    try {
      const res = await fetch(url, { headers, signal: ctl.signal, redirect: 'follow' });
      if (!res.ok) { const e = new Error('HTTP ' + res.status); e.fatal = true; throw e; }
      const reader = res.body.getReader();
      const chunks = []; let n = 0; let tFirst = 0;
      while (n < maxBytes) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!tFirst) tFirst = Date.now();
        chunks.push(value); n += value.length;
      }
      ctl.abort();
      return { buf: Buffer.concat(chunks), finalUrl: res.url || url, ms: Date.now() - t0, dlMs: Date.now() - (tFirst || t0) };
    } finally { clearTimeout(t); }
  });
}

const attrNum = (s, k) => { const m = s.match(new RegExp(k + '=(\\d+)')); return m ? +m[1] : 0; };

async function probe(e) {
  const headers = { 'User-Agent': CFG.defaultUA, ...e.headers };
  const t0 = Date.now();
  let url = e.url.replace(/#.*$/, '');
  let bitrate = 0, variants = [], height = 0;
  for (let depth = 0; depth < 5; depth++) {
    const r = await get(url, headers, 512 * 1024);
    const head = r.buf.slice(0, 512).toString('utf8').trimStart();
    if (head.startsWith('#EXTM3U')) {
      const pl = r.buf.toString('utf8');
      const ls = pl.split(/\r?\n/).map(l => l.trim());
      if (pl.includes('#EXT-X-STREAM-INF')) {
        // master playlist: record every quality level, then test the one a slow (~2 Mbps) connection would play:
        // the sharpest variant that fits the low-bandwidth budget, or the lightest one if none fits.
        variants = [];
        for (let i = 0; i < ls.length; i++) if (ls[i].startsWith('#EXT-X-STREAM-INF')) {
          const uri = ls.slice(i + 1).find(l => l && !l.startsWith('#'));
          const res = (ls[i].match(/RESOLUTION=(\d+)x(\d+)/) || []);
          const codecs = (ls[i].match(/CODECS="([^"]*)"/) || [])[1] || '';
          if (uri) variants.push({ kbps: Math.round(attrNum(ls[i], 'BANDWIDTH') / 1000), height: +res[2] || 0, codecs, uri });
        }
        if (!variants.length) throw new Error('empty master playlist');
        const fitting = variants.filter(v => v.kbps && v.kbps <= CFG.lowBandwidthKbps).sort((a, b) => b.height - a.height || b.kbps - a.kbps);
        const pick = fitting[0] || [...variants].sort((a, b) => (a.kbps || 1e9) - (b.kbps || 1e9))[0];
        bitrate = pick.kbps * 1000; height = pick.height;
        url = new URL(pick.uri, r.finalUrl).href;
        variants = variants.map(({ uri, ...v }) => v);
        continue;
      }
      // media playlist: fetch the newest segment and time it
      let segUri = null, dur = 0;
      for (let i = ls.length - 1; i >= 0; i--) if (ls[i] && !ls[i].startsWith('#')) {
        segUri = ls[i]; const inf = ls.slice(0, i).reverse().find(l => l.startsWith('#EXTINF:'));
        dur = inf ? parseFloat(inf.slice(8)) : 0; break;
      }
      if (!segUri) throw new Error('no segments');
      const segUrl = new URL(segUri, r.finalUrl).href;
      if (/\.m3u8?(\?|$)/i.test(segUri)) { url = segUrl; continue; }
      const seg = await get(segUrl, headers, 4 * 1024 * 1024);
      if (seg.buf.length < 2048) throw new Error('segment too small');
      const speedKbps = seg.buf.length * 8 / Math.max(seg.dlMs, 1);
      const needKbps = seg.buf.length < 4 * 1024 * 1024 && dur > 0 ? seg.buf.length * 8 / dur / 1000 : bitrate / 1000;
      return { type: 'hls', speedKbps: Math.round(speedKbps), needKbps: Math.round(needKbps), startMs: Date.now() - t0, variants, height };
    }
    if (/^<\?xml|^<MPD/i.test(head) && /<MPD/i.test(r.buf.toString('utf8', 0, 4096))) {
      // manifest reachable; DRM keys kept as-is. Record video quality levels from the manifest.
      const mpd = r.buf.toString('utf8');
      const reps = [...mpd.matchAll(/<Representation\b[^>]*>/g)].map(m => m[0])
        .filter(t => /height=/.test(t) || /video/.test(t))
        .map(t => ({ kbps: Math.round(attrNum(t.replace(/"/g, ''), 'bandwidth') / 1000), height: attrNum(t.replace(/"/g, ''), 'height'), codecs: (t.match(/codecs="([^"]*)"/) || [])[1] || '' }))
        .filter(v => v.kbps);
      const fit = reps.filter(v => v.kbps <= CFG.lowBandwidthKbps).sort((a, b) => b.height - a.height)[0];
      return { type: 'dash', speedKbps: 0, needKbps: fit ? fit.kbps : 0, startMs: Date.now() - t0, variants: reps, height: fit ? fit.height : 0 };
    }
    if (/^<(!doctype|html)/i.test(head)) throw new Error('got a web page, not video');
    if (r.buf.length < 16 * 1024) throw new Error('stream sent too little data');
    const speedKbps = r.buf.length * 8 / Math.max(r.dlMs, 1);
    return { type: 'direct', speedKbps: Math.round(speedKbps), needKbps: 0, startMs: Date.now() - t0 };
  }
  throw new Error('too many playlist redirects');
}

async function check(e) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const p = await probe(e);
      e.ok = true; Object.assign(e, p);
      e.smooth = !p.needKbps || p.speedKbps >= p.needKbps * CFG.smoothFactor;
      delete e.err; return;
    } catch (err) {
      e.ok = false;
      e.err = err.name === 'AbortError' ? 'timeout' : (err.cause?.code || err.message);
      if (err.fatal) return;      // 403/404 etc: no point retrying
    }
  }
}

// ---------------------------------------------------------------- names
function displayName(n) {
  return n.replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, '').replace(/^\s*\d{1,4}\s*[.)-]\s*/, '').replace(/\s+(KB|Ind)\s*$/i, '').replace(/\[[^\]]*\]/g, ' ').replace(/\((\d+|\d{3,4}p|backup|bdix|server ?\d*|link ?\d*|[a-z]?\d+)\)/gi, ' ')
    .replace(/(\s*\(\d+\))+/g, ' ').replace(/[|•★♛]+.*$/, '').replace(/\s+/g, ' ').trim() || n.trim();
}
function channelKey(n) {
  return displayName(n).toLowerCase()
    .replace(/\b(fhd|uhd|4k|sd|1080p?|720p?|480p?|360p?|live|backup|bdix|tv|channel|official|bd|bangladesh|server|link|hevc|h265)\b/g, ' ')
    .replace(/[^a-z0-9ঀ-৿]+/g, '').trim();
}

// ---------------------------------------------------------------- main
// --no-test : reuse results from the last run (tested.json) and only redo naming/categories/output.
const NO_TEST = process.argv.includes('--no-test');
const CACHE = path.join(DIR, 'tested.json');
const sources = NO_TEST ? [] : JSON.parse(fs.readFileSync(path.join(DIR, 'sources.json'), 'utf8')).sources;
let all = [];
let sourceStats = [];
for (const s of sources) {
  const url = s.url || `https://raw.githubusercontent.com/${s.repo}/HEAD/${s.path.split('/').map(encodeURIComponent).join('/')}`;
  const label = s.repo ? `${s.repo}/${s.path}` : s.url;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'playlist-builder' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const items = parseM3U(await r.text(), label);
    all.push(...items);
    sourceStats.push({ source: label, entries: items.length });
    console.error(`source ok   ${String(items.length).padStart(5)}  ${label}`);
  } catch (err) {
    sourceStats.push({ source: label, error: err.message });
    console.error(`source FAIL        ${label}: ${err.message}`);
  }
}

let before = all.length;
let todo;
const tStart = Date.now();
if (NO_TEST) {
  const c = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  ({ before, sourceStats, todo } = c);
  console.error(`Reusing ${todo.length} test results from ${c.built}`);
} else {
  all = all.filter(e => !ADULT.test(e.group + ' ' + e.name) && !JUNK.test(e.group + ' ' + e.name));
  const unique = new Map();
  for (const e of all) {
    const k = e.url.replace(/#.*$/, '');
    if (!unique.has(k)) { e.alsoNamed = []; unique.set(k, e); }
    else { const u = unique.get(k); if (!u.logo && e.logo) u.logo = e.logo; u.alsoNamed.push([e.group, e.name]); }
  }
  todo = [...unique.values()];
  console.error(`\n${before} entries -> ${all.length} after adult/promo filter -> ${todo.length} unique stream URLs. Testing...`);

  let next = 0, done = 0;
  await Promise.all(Array.from({ length: CFG.concurrency }, async () => {
    while (next < todo.length) {
      const e = todo[next++];
      await check(e);
      if (++done % 250 === 0) console.error(`  tested ${done}/${todo.length}  (${Math.round((Date.now() - tStart) / 1000)}s, ${todo.filter(x => x.ok).length} working so far)`);
    }
  }));
  fs.writeFileSync(CACHE, JSON.stringify({ built: new Date().toISOString(), before, sourceStats, todo }));
}

// group working streams into channels
const working = todo.filter(e => e.ok);
const channels = new Map();
for (const e of working) {
  const key = channelKey(e.name) || e.url;
  if (!channels.has(key)) channels.set(key, []);
  channels.get(key).push(e);
}
// Ranking, most important first:
//  1. fits a ~2 Mbps connection (has a quality level at or under lowBandwidthKbps)
//  2. downloaded comfortably faster than its bitrate ("smooth")
//  3. sharpest picture within that budget
//  4. HLS (adaptive) over plain streams, then fastest start
const fitsLow = e => !!e.needKbps && e.needKbps <= CFG.lowBandwidthKbps;
const score = e => (fitsLow(e) ? 2e6 : 0) + (e.smooth ? 1e6 : 0) + Math.min(e.height || 0, 1080) * 500
  + (e.type === 'hls' ? 1e5 : e.type === 'direct' ? 5e4 : 0) - Math.min(e.startMs, 30000);
const final = [];
for (const [key, list] of channels) {
  list.sort((a, b) => score(b) - score(a));
  const best = list[0];
  // category: majority vote across all sources' labels for this channel
  const votes = {};
  for (const e of list) for (const [g, n] of [[e.group, e.name], ...(e.alsoNamed || [])]) {
    const c = classify(g, n);
    if (c !== 'Others') votes[c] = (votes[c] || 0) + (channelKey(n) === key ? 3 : 1);   // a channel's own name outweighs other labels on the same link
  }
  const category = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Others';
  const name = displayName(best.name);
  const logo = list.find(e => e.logo)?.logo || '';
  const streams = list.slice(0, CFG.maxPerChannelApp).map(e => ({
    url: e.url, headers: e.headers, kodiprops: e.kodi, type: e.type, smooth: e.smooth,
    lowBandwidth: fitsLow(e), height: e.height || 0, variants: e.variants || [],
    speedKbps: e.speedKbps, bitrateKbps: e.needKbps, startMs: e.startMs, source: e.source,
  }));
  final.push({ id: key, name, category, logo, tvgId: list.find(e => e.tvgId)?.tvgId || '', streams });
}
final.sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || a.name.localeCompare(b.name));

// ---------------------------------------------------------------- write outputs
const stamp = new Date().toISOString();
const m3u = ['#EXTM3U', `# Merged & tested BD IPTV playlist - built ${stamp}`, `# ${final.length} channels; only streams that played on the build machine's network are included.`];
for (const ch of final) {
  ch.streams.slice(0, CFG.maxPerChannel).forEach((s, i) => {
    const title = i === 0 ? ch.name : `${ch.name} (Backup)`;
    m3u.push(`#EXTINF:-1 tvg-id="${ch.tvgId}" tvg-name="${ch.name.replace(/"/g, "'")}" tvg-logo="${ch.logo}" group-title="${ch.category}",${title}`);
    if (s.headers['User-Agent']) m3u.push(`#EXTVLCOPT:http-user-agent=${s.headers['User-Agent']}`);
    if (s.headers.Referer) m3u.push(`#EXTVLCOPT:http-referrer=${s.headers.Referer}`);
    if (s.headers.Cookie || s.headers.Origin) {
      const h = {}; if (s.headers.Cookie) h.cookie = s.headers.Cookie; if (s.headers.Origin) h.origin = s.headers.Origin;
      m3u.push(`#EXTHTTP:${JSON.stringify(h)}`);
    }
    m3u.push(...s.kodiprops);
    m3u.push(s.url);
  });
}
fs.writeFileSync(path.join(DIR, 'playlist.m3u'), m3u.join('\n') + '\n', 'utf8');
const usedCats = CATEGORIES.filter(c => final.some(ch => ch.category === c));
fs.writeFileSync(path.join(DIR, 'channels.json'), JSON.stringify({ updated: stamp, categories: usedCats, channels: final }, null, 2));
// Compact version for the app: no debug fields, no whitespace, so it downloads fast on slow connections.
const strip = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== false && !(Array.isArray(v) && !v.length) && !(v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)));
fs.writeFileSync(path.join(DIR, 'channels.min.json'), JSON.stringify({
  v: 1, updated: stamp, categories: usedCats,
  channels: final.map(ch => strip({ id: ch.id, n: ch.name, c: usedCats.indexOf(ch.category), l: ch.logo, s: ch.streams.map(s => strip({
    u: s.url, h: s.headers, k: s.kodiprops, t: s.type, lb: s.lowBandwidth, sm: s.smooth, p: s.height || undefined, b: s.bitrateKbps || undefined,
    q: s.variants.map(v => [v.kbps, v.height, v.codecs]),
  })) })),
}));

const perCat = {};
for (const ch of final) perCat[ch.category] = (perCat[ch.category] || 0) + 1;
const errs = {};
for (const e of todo.filter(x => !x.ok)) errs[e.err] = (errs[e.err] || 0) + 1;
fs.writeFileSync(path.join(DIR, 'report.json'), JSON.stringify({
  built: stamp, sources: sourceStats, totals: { entries: before, testedUrls: todo.length, workingUrls: working.length,
    channels: final.length, smoothChannels: final.filter(c => c.streams[0].smooth).length },
  perCategory: perCat, failureReasons: Object.fromEntries(Object.entries(errs).sort((a, b) => b[1] - a[1])),
}, null, 2));

console.log(`\nDone in ${Math.round((Date.now() - tStart) / 1000)}s: ${working.length}/${todo.length} stream URLs work -> ${final.length} channels`);
for (const c of CATEGORIES) if (perCat[c]) console.log(`  ${c.padEnd(14)} ${perCat[c]}`);
