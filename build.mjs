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
  maxPerChannel: 1,          // streams per channel in playlist.m3u: 1 = each channel listed exactly once (backups live in channels.json for the app)
  maxPerChannelApp: 8,       // streams per channel in channels.json (the app checks these on each network and fails over through them)
  lowBandwidthKbps: 1600,    // a stream "fits low bandwidth" if it has a quality level at or under this
                             // (leaves headroom on a ~2 Mbps line / weak 2.4 GHz Wi-Fi)
  smoothFactor: 1.2,         // download speed must be >= 1.2x the stream bitrate to count as smooth
  defaultUA: 'Mozilla/5.0 (Linux; Android 12; Android TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
};

// ---------------------------------------------------------------- categories
// Order here = order in the final playlist.
const CATEGORIES = ['Live Events', 'Bangla', 'Bangla News', 'Sports', 'Indian Bangla', 'Hindi', 'English',
  'Movies', 'News', 'Kids', 'Documentary', 'Music', 'Religious', 'Radio', 'Others'];

const BD_NEWS = /somoy|jamuna|independent|ekattor|71 tv|^channel ?24( news)?$|dbc|^news ?24( bangla)?$|atn news|^ekhon( tv)?$|bangla ?vision news|desh tv news|rtv news|ntv news|channel i news|btv news|jago news|bbc bangla/i;
const INDIAN_BANGLA = /jalsha|zee bangla|colors bangla|sun bangla|aakash aath|akash aath|enterr10 bangla|sony aath|ruposhi bangla|abp ananda|ananda barta|\br ?plus\b|calcutta|kolkata|zee 24 ghanta|tv9 bangla|news18 bangla|dd bangla|sangeet bangla|klikk|hoichoi|republic bangla|zillar barta|rctv|news live bangla|news 21 bangla|amar bangla ind|biswa bangla|balurghat|enter ?r?10|khushboo|amar bangla|rupasi|rupasy|tv ?9 bangla|aakaash|aakash bangla|sananda|ekhon kolkata|jaan bangla|colou?r bangla|shree bangla|ruposhi/i;
const BD_CARTOONS = /gopal bhar|motu patlu|doraemon|oggy|shin ?chan|nonta fonta|thakumar jhuli|tenida|ben 10|ninja hattori|nut boltu|lullu|bantul|shiva\b|pakdam|chhota bheem|tom (and|&) jerry|mr\.? bean|cartoon/i;
const FOREIGN = /[\u0400-\u04ff]|kronehit|telugu|tamil|kannada|malayalam|marathi|punjabi|gujarati|afrique|vitrina|chinese|japan|korea|fashion|arab|turk|urdu|pakistan|nepal|sinhala|\bru\b|russia/i;
const RELIGIOUS_NAMES = /islam|imam hussein|bhakti|bhakthi|bhajan|gurbani|krsna|krishna|hosanna|grace tv|goodness|god tv|church|ewtn|harvest tv|sandesh|divya|darshan|ahlulbayt|hadi tv|fazal|aradana|awakening|arihant|chintpurni|aastha|sanskar|satsang|ramayan|mahavir|jinvani|paras|ishwar|al ?quran|sunnah|madani|peace tv|iqra|huda/i;
const BIZ_NEWS = /cnbc|cnn|bloomberg|fox business|al jazeera|bbc world|sky news|euronews|france 24|dw\b|cgtn|nhk|abc news|cbs news|nbc news|ndtv|aaj tak|zee news|abp news|india today|times now|republic/i;
// Used for sources marked "only": "bangla": keep just Bangladeshi + Indian Bangla channels from big mixed lists.
const BANGLA_ONLY = /somoy|jamuna|independent tv|ekattor|channel ?24|\bdbc\b|^(ntv|rtv|btv|atn)( (hd|bangla|europe|uk|usa|news|national|ctg|chattogram|world|bd))*$|^ekhon( tv)?$|atn bangla|atn news|channel i\b|maasranga|boishakhi|bangla ?vision|desh tv|deshi|deepto|nagorik|gazi|asian tv|ekushey|ekushe|\bmy tv\b|mohona|\bsa tv\b|bijoy|ananda|global tv|nexus|green tv|duronto|\bt ?sports\b|bangla|bengali|jalsha|sony aath|aakash aath|akash aath|enterr10|ruposhi|\br ?plus\b|kolkata|calcutta|ghanta|channel 9|channel s\b|banglar|probashi|jago|bioscope|toffee|sangsad|bongo|bd ?news|news ?24|sun bangla|colors bangla|zee bangla/i;
const ADULT =/adult|xxx|18\+|porn|playboy|brazzers|hustler|redlight|private tv|erotic|\bsexy?\b|vivid/i;
const JUNK = /promo|welcome|telegram|join us|contact|support us|subscribe|donate|notice|update info|test stream/i;

function classify(group, name) {
  const g = (group || '').toLowerCase(), n = displayName(name || '').toLowerCase(), both = g + ' ' + n;
  if (/radio|\bfm\b/.test(g) || /\bfm\b|radio|akashvani|^air /.test(n)) return 'Radio';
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
  if (/animal planet|nat ?geo wild|wild ?earth/.test(n)) return 'Documentary';
  if (/kid|cartoon|animation|anime\b|junior/.test(both) || /duronto|nick|pogo|cartoon|disney|baby|jr\b|hungama|sony yay|discovery kids|da vinci/.test(n)) return 'Kids';
  if (/relig|islam|quran|peace|madani|makkah|madina|bhakti|aastha|sanskar|hajj/.test(both)) return 'Religious';
  if (/music|song|mtv|9xm|b4u music|zing|mastiii|sangeet|gaan/.test(both)) return 'Music';
  if (/docu|infotain|wildlife|educat|travel|discovery|nat ?geo|history|animal planet|science|knowledge|\btlc\b|investigation discovery|love nature|curiosity/.test(both)) return 'Documentary';
  if (/bangla|bangladesh/.test(n) && !/news/.test(n)) return 'Bangla';
  if (/news/.test(both)) {
    if (/bangla|bangladesh|\bbd\b/.test(n) && !/india|\bind\b/.test(n)) return 'Bangla News';
    return 'News';
  }
  if (/movie|cinema|film|hbo|cinemax|\bmovies\b/.test(both) || /sony max|star gold|&\s?pictures|and pictures|zee action|zee classic|sony pix|\bmnx\b|\bmn\+|romedy|\bpix\b|b4u movies|utv movies|utv action|colors cineplex|star movies|sony wah|filmy/.test(n)) return 'Movies';
  if (/hindi|india|bollywood|star plus|zee tv|colors|sony|sab|&tv|star bharat|dangal/.test(both)) return 'Hindi';
  if (/bangla|bangladesh|\bbd\b|bdix|akash|toffee|dhaka|deshi|ftp/.test(g) ||
      /^(ntv|rtv|btv|atn)( (hd|bangla|europe|uk|usa|news|national|ctg|chattogram|world|bd))*$|channel i\b|channel s\b|bangla ?vision|deshi|ekusey|probashi|maasranga|boishakhi|banglavision|desh tv|deepto|nagorik|gazi|asian tv|ekushey|my tv|mohona|sa tv|bijoy|ananda tv|global tv|nexus|green tv|duronto/.test(n)) return 'Bangla';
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

// Cloud runs (outside Bangladesh): a server that timed out 3 times and never answered is unreachable from there
// (usually a BDIX server), so its other links are not waited on one by one; carry-over keeps the ones known to work.
const hostStats = new Map();
const hostOf = u => { try { return new URL(u).host; } catch { return u; } };
async function check(e) {
  const hs = hostStats.get(hostOf(e.url)) || { ok: 0, dead: 0 };
  hostStats.set(hostOf(e.url), hs);
  if (CLOUD && hs.ok === 0 && hs.dead >= 3) { e.ok = false; e.err = 'host unreachable from here'; return; }
  for (let attempt = 0; attempt < (CLOUD ? 1 : 2); attempt++) {
    try {
      const p = await probe(e);
      hs.ok++;
      e.ok = true; Object.assign(e, p); e.verified = new Date().toISOString();
      e.smooth = !p.needKbps || p.speedKbps >= p.needKbps * CFG.smoothFactor;
      delete e.err; return;
    } catch (err) {
      e.ok = false;
      e.err = err.name === 'AbortError' ? 'timeout' : (err.cause?.code || err.message);
      if (/timeout|ETIMEDOUT|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|ECONNRESET|UND_ERR_CONNECT/.test(e.err)) hs.dead++;
      if (err.fatal) return;      // 403/404 etc: no point retrying
    }
  }
}

// ---------------------------------------------------------------- names
function displayName(n) {
  return n
    .replace(/[​-‏‪-‮﻿]/g, '')                  // invisible characters
    .replace(/^\s*[┃|║]\s*[^┃|║]{1,20}[┃|║]\s*/, '')                     // "┃BANGLA┃ NTV" source tags
    .replace(/^\s*(BD|PK|IN|UK|US|BAN|BN|IND)\s*[:_|-]\s*/i, '')          // "BD_Somoy TV", "BD: Nagorik"
    .replace(/^\s*\d{1,4}\s*[.)-]\s*/, '')                                // "039. Ananda TV"
    .replace(/\[[^\]]*\]/g, ' ')                                          // "[Backup 1]", "[Not 24/7]", "[Geo-blocked]"
    .replace(/\(\s*(\d+|\d{3,4}p|back-?up\s*\d*|bdix|server ?\d*|link ?\d*|[a-z]?\d+|ads only|geo-?blocked|not 24\/7|hd|sd|fhd)?\s*\)/gi, ' ')  // "(576p)", "( )", "(Back-Up)"
    .replace(/\s+(KB|Ind)\s*$/i, '')                                       // source suffixes
    .replace(/\s+-?\s*back-?up\s*\d*\s*$/i, '')                           // trailing "Backup 2"
    .replace(/[|•★♛]+.*$/, '')
    .replace(/\s+/g, ' ').trim() || n.trim();
}
// Different playlists spell the same channel differently. Each rule maps a variant onto one canonical name
// so the channel appears ONCE, with all its links merged behind it. Add more here when you spot duplicates
// (report.json -> possibleDuplicates lists likely candidates after every build).
const ALIASES = [
  [/\btv ?9\b/g, 'tv9'], [/^news ?24( bangla)?$/g, 'news24'],
  [/\b(aakaash|aakash|akash) (aath|ahtt|8)\b/g, 'aakash aath'],
  [/\benter ?r?10\b/g, 'enterr10'],
  [/^(akhon|ekhon) kolkata$/g, 'ekhon kolkata'],
  [/\bcolou?r bangla cinema\b/g, 'colors bangla cinema'],
  [/^khushboo( bangla)?$/g, 'khushboo bangla'],
  [/নাগরিক টিভি/g, 'nagorik'], [/বিটিভি চট্টগ্রাম/g, 'btv ctg'], [/বিটিভি নিউজ/g, 'btv news'], [/^বিটিভি$/g, 'btv'],
  [/সময় টিভি|^সময়$/g, 'somoy'], [/যমুনা টিভি/g, 'jamuna'], [/চ্যানেল আই/g, 'channel i'], [/এনটিভি/g, 'ntv'], [/আরটিভি/g, 'rtv'],
  [/^(btv )?(sangsad|shangshad|sangshad)( television| tv)?$/g, 'sangsad'],
  [/^rana cables?( tv)?$/g, 'rana cable'], [/^mytv$/g, 'my tv'], [/^g ?tv( bangla)?$/g, 'gazi tv'], [/\banando\b/g, 'ananda'],
  [/\b(rupasi|rupasy|ruposhi) bangla\b/g, 'ruposhi bangla'], [/\bjankhar\b/g, 'jhankar'], [/^deshi tv bangla$/g, 'deshi tv'],
  [/^ntv bangla$/g, 'ntv'], [/^ntv (tv )?uk$/g, 'ntv europe'],
  [/^sananda tv.*$/g, 'sananda'],
  [/\bekush(e|ey|ay|ee)\b|\bekusey\b/g, 'ekushey'],
  [/\bsomoy news\b/g, 'somoy'],
  [/\bjamuna news\b/g, 'jamuna'],
  [/\bindependent news\b/g, 'independent'],
  [/\b(ekattor|ekattur|71)( tv| news)?\b/g, 'ekattor'],
  [/\bbtv (national|dhaka|world)\b/g, 'btv'],
  [/\bmasranga|maasrangha\b/g, 'maasranga'],
  [/\bbangla vision\b/g, 'banglavision'],
  [/\bt[- ]?sports( \d+)?\b/g, 'tsports'],   // Bangladesh has one T Sports; "T Sports 2/4/7" are relabelled copies
  [/\bnat ?geo\b|\bnational geographic( channel)?\b/g, 'natgeo'],
  [/\bnat ?geo wild\b|\bnational geographic wild\b/g, 'natgeowild'],
  [/\bstar sports one\b/g, 'star sports 1'],
  [/\bsony ten\b/g, 'sony ten'],
  [/\bhistory tv ?18\b/g, 'history tv18'],
  [/\bcolors bangla\b/g, 'colors bangla'],
  [/\b(star )?jalsha movi(e|es|s)\b/g, 'star jalsha movies'],
  [/^jalsha( bangla)?( bd)?$/g, 'star jalsha'],
  [/\bal ?jazeera english\b/g, 'al jazeera'],
  [/\s+-\s+aq$/g, ''],                                  // "- AQ" is a source tag, not part of the name
  [/\buttrakhand\b/g, 'uttarakhand'],
  [/\bdrisya\b/g, 'drishya'],
  [/\bxtream sports\b/g, 'xtrem sports'],
  [/\bnews18 bangla news\b/g, 'news18 bangla'],
  [/^bbc news \(uk\)$/g, 'bbc news'],
  [/^ndtv( news| 24x7)$/g, 'ndtv'],
];
function channelKey(n) {
  let s = displayName(n).toLowerCase().replace(/&/g, ' and ')
    .replace(/\b(hd|fhd|uhd|4k|sd|hq|1080p?|720p?|576p?|480p?|360p?)\b/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [re, to] of ALIASES) s = s.replace(re, to);
  return s
    // quality / format / marketing words never make a different channel: NTV and NTV HD are the same channel
    .replace(/\b(hd|fhd|uhd|4k|sd|hq|1080p?|720p?|480p?|360p?|live|backup|bdix|tv|channel|official|bd|bangladesh|server|link|hevc|h265|hls|stream)\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '').trim();   // keep every script's letters: "Нижний Новгород 24" must not shrink to "24"
}
const levenshtein = (a, b) => {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};

// ---------------------------------------------------------------- main
// --no-test : reuse results from the last run (tested.json) and only redo naming/categories/output.
const NO_TEST = process.argv.includes('--no-test');
// --cloud : running on GitHub Actions (outside Bangladesh), see the carry-over step below.
const CLOUD = process.argv.includes('--cloud');
const CARRY_DAYS = 7;
if (CLOUD) CFG.timeoutMs = 6000;
const CACHE = path.join(DIR, 'tested.json');
const sources = NO_TEST ? [] : JSON.parse(fs.readFileSync(path.join(DIR, 'sources.json'), 'utf8')).sources;
let all = [];
let sourceStats = [];
const fetched = new Array(sources.length);
let srcNext = 0;
await Promise.all(Array.from({ length: 8 }, async () => {      // download sources 8 at a time
  while (srcNext < sources.length) {
    const idx = srcNext++, s = sources[idx];
    const url = s.url || `https://raw.githubusercontent.com/${s.repo}/HEAD/${s.path.split('/').map(encodeURIComponent).join('/')}`;
    const label = s.repo ? `${s.repo}/${s.path}` : s.url;
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'playlist-builder' }, signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      let items = parseM3U(await r.text(), label);
      if (s.only === 'bangla') items = items.filter(e => BANGLA_ONLY.test(displayName(e.name)) || /bangla|bangladesh|bdix|\bbd\b/i.test(e.group));
      fetched[idx] = items;
      sourceStats[idx] = { source: label, entries: items.length };
    } catch (err) {
      fetched[idx] = [];
      sourceStats[idx] = { source: label, error: err.message };
      console.error(`source FAIL  ${label}: ${err.message}`);
    }
  }
}));
for (const items of fetched) all.push(...items);   // keep sources.json order (earlier sources win duplicates)
if (sources.length) console.error(`sources: ${sourceStats.filter(s => !s.error).length}/${sources.length} downloaded`);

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
  // --cloud (GitHub Actions): the runner is outside Bangladesh, so BDIX-only links fail there. A link that failed here but
  // passed a test on a Bangladeshi network in the last CARRY_DAYS days (it is in the published channels.json) is kept.
  if (CLOUD && fs.existsSync(path.join(DIR, 'channels.json'))) {
    const prev = JSON.parse(fs.readFileSync(path.join(DIR, 'channels.json'), 'utf8'));
    const known = new Map();
    for (const ch of prev.channels) for (const st of ch.streams) known.set(st.url.replace(/#.*$/, ''), { ...st, verified: st.verified || prev.updated });
    let carried = 0;
    for (const e of todo) {
      const st = !e.ok && known.get(e.url.replace(/#.*$/, ''));
      if (!st || Date.now() - Date.parse(st.verified) > CARRY_DAYS * 864e5) continue;
      Object.assign(e, { ok: true, carried: true, verified: st.verified, type: st.type, smooth: st.smooth, height: st.height,
        variants: st.variants, speedKbps: st.speedKbps, needKbps: st.bitrateKbps, startMs: st.startMs ?? 5000 });
      delete e.err; carried++;
    }
    console.error(`cloud run: kept ${carried} links that failed from here but passed on a Bangladeshi network within ${CARRY_DAYS} days`);
  }
  fs.writeFileSync(CACHE, JSON.stringify({ built: new Date().toISOString(), before, sourceStats, todo }));
}

// group working streams into channels
const banglaOnlySources = new Set(JSON.parse(fs.readFileSync(path.join(DIR, 'sources.json'), 'utf8')).sources
  .filter(s => s.only === 'bangla').map(s => s.repo ? `${s.repo}/${s.path}` : s.url));
const passesBanglaOnly = e => !/[\u0400-\u04ff]/.test(e.name) && BANGLA_ONLY.test(displayName(e.name)) || /bangla|bangladesh|bdix|\bbd\b/i.test(e.group);
const isVodFile = e => /\.(mp4|mkv|avi|mov|webm)(\?|$)/i.test(e.url.replace(/#.*$/, '')) || /webdl|web-dl|\.mp4\b/i.test(e.name);
// Links whose server did not answer at all (timeout, refused, unreachable) may still work on another ISP: BDIX servers
// are only reachable inside some networks. They are published as "unverified" (ranked last); each app checks them on its
// own network. Links whose domain no longer exists (ENOTFOUND) or that answered with an error are dropped.
const NO_ANSWER = /timeout|ETIMEDOUT|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ECONNRESET|UND_ERR_CONNECT|unreachable from here/;
for (const e of todo) if (!e.ok && NO_ANSWER.test(e.err || '')) {
  e.unverified = true;
  e.type ||= /\.mpd(\?|$)/i.test(e.url) ? 'dash' : /m3u8/i.test(e.url) ? 'hls' : 'direct';
  e.startMs = 30000;
}
const working = todo.filter(e => (e.ok || e.unverified) && !isVodFile(e) && !(banglaOnlySources.has(e.source) && !passesBanglaOnly(e)));
const channels = new Map();
for (const e of working) {
  const key = channelKey(e.name) || e.url;
  if (!channels.has(key)) channels.set(key, []);
  channels.get(key).push(e);
}
// Same name, different country: Russian/Turkish/Mongolian "NTV", Russian "24", Indian "News 24"... must not be merged
// into the Bangladeshi channel (they won the ranking with 1080p and brought their own logo and video).
const bdSignal = e => /bangla|bangladesh|bengali|\bbd\b|bdix|[\u0980-\u09ff]/i.test([e.group, e.name, ...(e.alsoNamed || []).flat()].join(' '))
  || /bangla|bangladesh|[-_/]bd[-_./]/i.test(e.logo || '') || /\bbd\b|bangla|aynaott|ncare|jagobd|toffee|bdix/i.test(e.url);
const FOREIGN_TAG = /[\u0400-\u04ff]|^\s*(PK|RU|TR|AU)\s*[:_|-]|\((russia|cambodia|turkey|kenya|mongolia|uganda|pakistan|india)\)|\bntv ?\+/i;
const FOREIGN_HOST = /^https?:\/\/[^/]*(\.(ru|mn|br|tr|kh|ua|kz|au|in)(:\d+)?\/|rutube|skynewsau|citynews|tangotv|skygo|balkanweb|rwanda|amg\d+-|pishow|maxdigitaltv)/i;
const NAME_SHARED_ABROAD = new Set(['ntv', '24', 'news24', 'global', 'btv']);   // these need a positive Bangladesh signal
const droppedLookalikes = [];
for (const [key, list] of channels) {
  if (!list.some(bdSignal)) continue;                    // not a Bangladeshi channel
  const shared = NAME_SHARED_ABROAD.has(key);
  const keep = list.filter(e => !FOREIGN_TAG.test(e.name + ' ' + e.group)
    && !(shared && (FOREIGN_HOST.test(e.url) || /^\s*IN\s*[:_|-]/i.test(e.name) || !bdSignal(e))));
  for (const e of list) if (!keep.includes(e)) droppedLookalikes.push(`${e.name} @ ${e.url.replace(/^https?:\/\//, '').slice(0, 40)}`);
  if (keep.length) channels.set(key, keep); else channels.delete(key);
}
console.error(`foreign look-alikes removed from Bangladeshi channels: ${droppedLookalikes.length}`);
// Goal: the sharpest picture the viewer's connection can hold at any moment. The app's player switches between a
// link's quality levels on the fly (best -> better -> good), so the most valuable link is one with a WIDE quality
// ladder: a light level that still plays on a slow line (~2 Mbps) AND sharp levels (720p/1080p) to climb to when
// the network is good. Ranking, most important first:
//  1. adaptive ladder that covers both slow and fast connections
//  2. downloaded comfortably faster than its bitrate ("smooth")
//  3. highest resolution available
//  4. still plays on a slow line at all (fallback for single-quality links)
//  5. HLS over plain streams, then fastest start
// The app re-ranks on each device using the speed it actually measures (variants are kept in channels.json).
const fitsLow = e => !!e.needKbps && e.needKbps <= CFG.lowBandwidthKbps;
const maxHeight = e => Math.max(e.height || 0, ...(e.variants || []).map(v => v.height || 0));
const wideLadder = e => (e.variants || []).length >= 2 && fitsLow(e) && maxHeight(e) >= 720;
const score = e => (e.unverified ? -1e7 : 0) + (wideLadder(e) ? 3e6 : 0) + (e.smooth ? 1e6 : 0) + Math.min(maxHeight(e), 1080) * 500
  + (fitsLow(e) ? 4e5 : 0) + (e.type === 'hls' ? 1e5 : e.type === 'direct' ? 5e4 : 0) - Math.min(e.startMs, 30000);
// How widely carried each channel is (number of playlist entries naming it, working or not): used to order
// channels the first time a category gets numbered, so well-known channels get the low numbers.
const popularity = new Map();
for (const e of todo) for (const n of [e.name, ...(e.alsoNamed || []).map(x => x[1])]) {
  const k = channelKey(n); popularity.set(k, (popularity.get(k) || 0) + 1);
}
const final = [];
for (const [key, list] of channels) {
  list.sort((a, b) => score(b) - score(a));
  const best = list[0];
  // category: majority vote across all sources' labels for this channel
  const votes = {};
  // only tested links vote on category and name when the channel has any (unverified labels are noisier)
  const voters = list.some(e => !e.unverified) ? list.filter(e => !e.unverified) : list;
  for (const e of voters) for (const [g, n] of [[e.group, e.name], ...(e.alsoNamed || [])]) {
    const c = classify(g, n);
    if (c !== 'Others') votes[c] = (votes[c] || 0) + (channelKey(n) === key ? 3 : 1);   // a channel's own name outweighs other labels on the same link
  }
  const category = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Others';
  // Name: the spelling most sources use, without "HD/FHD" (quality is shown as a badge instead), shortest on ties.
  const nameVotes = {};
  for (const e of voters) for (const [, n] of [[e.group, e.name], ...(e.alsoNamed || [])]) {
    if (channelKey(n) !== key) continue;
    const clean = displayName(n).replace(/\s*\b(F?HD|UHD|4K|SD|HQ|1080p|720p)\b\s*/gi, ' ').replace(/\s+/g, ' ').trim();
    if (clean) nameVotes[clean] = (nameVotes[clean] || 0) + 1;
  }
  const name = Object.entries(nameVotes).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0] || displayName(best.name);
  const hd = list.some(e => (e.height || 0) >= 720) || list.some(e => /\b(F?HD|UHD|4K|1080p|720p)\b/i.test(e.name));
  // logo: one whose file name names this channel (not a playlist's own branding), from a Bangladeshi entry if possible
  const namesIt = e => e.logo && e.logo.toLowerCase().replace(/[^a-z0-9]/g, '').includes(key);
  const logo = (list.find(e => namesIt(e) && bdSignal(e)) || list.find(namesIt) || list.find(e => e.logo && bdSignal(e)) || list.find(e => e.logo))?.logo || '';
  const streams = list.slice(0, CFG.maxPerChannelApp).map(e => ({
    url: e.url, headers: e.headers, kodiprops: e.kodi, type: e.type, smooth: e.smooth,
    lowBandwidth: fitsLow(e), adaptive: wideLadder(e), height: e.height || 0, maxHeight: maxHeight(e), variants: e.variants || [],
    speedKbps: e.speedKbps, bitrateKbps: e.needKbps, startMs: e.startMs, source: e.source, verified: e.verified, unverified: e.unverified || undefined,
  }));
  final.push({ id: key, name, category, hd, logo, tvgId: list.find(e => e.tvgId)?.tvgId || '', streams, popularity: popularity.get(key) || 1 });
}

// ---------------------------------------------------------------- cable-style channel numbers
// Each category owns a number range. A channel keeps its number forever (stored in channel-numbers.json),
// so "Somoy TV = 202" stays true after every update. New channels get the next free number in their range;
// the first time a category is numbered, the most widely carried channels (in the most playlists) come first.
const NUMBER_RANGES = {
  'Live Events': [1, 99], 'Bangla': [101, 299], 'Bangla News': [301, 399], 'Sports': [401, 799],
  'Indian Bangla': [801, 899], 'Hindi': [901, 1199], 'English': [1201, 1499], 'Movies': [1501, 1699],
  'News': [1701, 2099], 'Kids': [2101, 2399], 'Documentary': [2401, 2599], 'Music': [2601, 2899],
  'Religious': [2901, 3099], 'Radio': [3101, 3199], 'Others': [3201, 3999],
};
const UNCONFIRMED = [5001, 9999];
const NUMBERS_FILE = path.join(DIR, 'channel-numbers.json');
const numbers = fs.existsSync(NUMBERS_FILE) ? JSON.parse(fs.readFileSync(NUMBERS_FILE, 'utf8')) : {};
// Live events are one-off matches that expire within hours: they are numbered fresh (1, 2, 3...) every build, never stored.
for (const [id, v] of Object.entries(numbers)) if (v.category === 'Live Events') delete numbers[id];
const usedNumbers = new Set(Object.values(numbers).map(v => v.number));
for (const ch of final) {
  const saved = numbers[ch.id];
  const [lo, hi] = NUMBER_RANGES[ch.category];
  // keep the saved number unless the channel moved to another category (then renumber within the new range)
  if (saved && saved.number >= lo && saved.number <= hi) ch.number = saved.number;
  // a channel nobody has confirmed yet (only unverified links) waits in 5001+ until a build network confirms it;
  // a channel that already has a number in its range keeps it even while its links are unverified
  else if (ch.streams[0].unverified && saved && saved.number >= UNCONFIRMED[0] && saved.number <= UNCONFIRMED[1]) ch.number = saved.number;
}
const toNumber = final.filter(ch => !ch.number)
  .sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || b.popularity - a.popularity || a.name.localeCompare(b.name));
for (const ch of toNumber) {
  const [lo, hi] = ch.streams[0].unverified ? UNCONFIRMED : NUMBER_RANGES[ch.category];
  let n = lo; while (n <= hi && usedNumbers.has(n)) n++;
  if (n > hi) { n = 4001; while (usedNumbers.has(n)) n++; }     // range full: overflow area
  ch.number = n; usedNumbers.add(n);
}
for (const ch of final) if (ch.category !== 'Live Events') numbers[ch.id] = { number: ch.number, name: ch.name, category: ch.category };
fs.writeFileSync(NUMBERS_FILE, JSON.stringify(Object.fromEntries(Object.entries(numbers).sort((a, b) => a[1].number - b[1].number)), null, 1));
final.sort((a, b) => a.number - b.number);

// Likely duplicates the alias rules missed (same category, names 1 letter apart or one containing the other).
const possibleDuplicates = [];
for (const c of CATEGORIES) {
  const inCat = final.filter(ch => ch.category === c);
  for (let i = 0; i < inCat.length; i++) for (let j = i + 1; j < inCat.length; j++) {
    const a = inCat[i].id, b = inCat[j].id;
    if (a.length < 4 || b.length < 4) continue;
    if (a.replace(/\d+/g, '') === b.replace(/\d+/g, '')) continue;   // ESPN 3 vs ESPN 4: different channels
    if (levenshtein(a, b) <= 1 || ((a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 4 && !/\d$/.test(a) && !/\d$/.test(b)))
      possibleDuplicates.push(`${c}: ${inCat[i].name}  <->  ${inCat[j].name}`);
  }
}

// ---------------------------------------------------------------- write outputs
const stamp = new Date().toISOString();
// playlist.m3u is for ordinary IPTV players, which can't check links: only channels with a tested link go in.
const tested = final.filter(ch => !ch.streams[0].unverified);
const m3u = ['#EXTM3U', `# Merged & tested BD IPTV playlist - built ${stamp}`, `# ${tested.length} channels; only streams that played on a build network are included.`];
for (const ch of tested) {
  ch.streams.filter(s => !s.unverified).slice(0, CFG.maxPerChannel).forEach((s, i) => {
    const title = i === 0 ? ch.name : `${ch.name} (Backup)`;
    m3u.push(`#EXTINF:-1 tvg-chno="${ch.number}" tvg-id="${ch.tvgId}" tvg-name="${ch.name.replace(/"/g, "'")}" tvg-logo="${ch.logo}" group-title="${ch.category}",${title}`);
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
  channels: final.map(ch => strip({ id: ch.id, no: ch.number, n: ch.name, c: usedCats.indexOf(ch.category), hd: ch.hd, l: ch.logo, s: ch.streams.map(s => strip({
    u: s.url, h: s.headers, k: s.kodiprops, t: s.type, lb: s.lowBandwidth, ad: s.adaptive, mh: s.maxHeight || undefined, sm: s.smooth, p: s.height || undefined, b: s.bitrateKbps || undefined,
    q: s.variants.map(v => [v.kbps, v.height, v.codecs]), x: s.unverified ? 1 : undefined,
  })) })),
}));

const perCat = {};
for (const ch of final) perCat[ch.category] = (perCat[ch.category] || 0) + 1;
const errs = {};
for (const e of todo.filter(x => !x.ok)) errs[e.err] = (errs[e.err] || 0) + 1;
fs.writeFileSync(path.join(DIR, 'report.json'), JSON.stringify({
  built: stamp, sources: sourceStats, totals: { entries: before, testedUrls: todo.length, workingUrls: working.length,
    channels: final.length, smoothChannels: final.filter(c => c.streams[0].smooth).length },
  perCategory: perCat, possibleDuplicates, droppedLookalikes, failureReasons: Object.fromEntries(Object.entries(errs).sort((a, b) => b[1] - a[1])),
}, null, 2));

console.log(`\nDone in ${Math.round((Date.now() - tStart) / 1000)}s: ${working.length}/${todo.length} stream URLs work -> ${final.length} channels`);
for (const c of CATEGORIES) if (perCat[c]) console.log(`  ${c.padEnd(14)} ${perCat[c]}`);
console.log(`possible duplicates to review: ${possibleDuplicates.length} (see report.json)`);
