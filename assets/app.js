/* ===== NOW PLAYING - shared site logic ===== */
const NP = {
  // Data published by Apps Script to the "data" branch
  DATA_BASE: (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
    ? '/data/'
    : 'https://raw.githubusercontent.com/yehcoh/nowplaying/data/',
  CONTACT_URL: 'https://script.google.com/macros/s/AKfycbybn_ZrzPCxIBoNtpUNNFIDAVPulx24tmQpG4fZiJIXEz3vk3MYXNOGqt7_rIW2NVs/exec',
  GOATCOUNTER_CODE: 'nowplaying', // GoatCounter site code
  PHONE: '077-211-6816',
  NEW_HOURS: 24,                  // "new!" badge window
  LISTS: [
    { id: 'now-playing', label: 'כל שעה' },
    { id: 'nowplaying12hours', label: 'כל 12 שעות' },
    { id: 'nowplaying1day', label: 'כל 24 שעות' },
    { id: 'nowplaying7day', label: 'כל שבוע' },
    { id: 'nowplaying1dayfiles', label: 'כל יום עם קבצים מצורפים' },
    { id: 'nowplaying7dayfiles', label: 'כל שבוע עם קבצים מצורפים' }
  ]
};

// ---------- Small helpers ----------

/** Escapes text before it goes into HTML (titles come from YouTube and file names). */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const qs = (sel, root) => (root || document).querySelector(sel);
const param = name => new URLSearchParams(location.search).get(name);

/*
 * Fresh data without waiting for the raw.githubusercontent cache (5 minutes):
 * 1. Ask the GitHub API for the latest commit SHA of the data branch (cached ~1 minute).
 * 2. Read the files at that exact commit: a commit URL is new, so it is never served stale.
 * The SHA is kept for 60s per browser tab to stay far below the API limit (60 calls/hour per visitor).
 * If the API is unreachable or rate-limited, fall back to the branch URL (up to 5 minutes old).
 */
const DATA_REPO = 'yehcoh/nowplaying';
const DATA_BRANCH = 'data';
const IS_LOCAL = NP.DATA_BASE.charAt(0) === '/';

// ---------- Test mode: open the site with ?test to see the test songs made in the admin page ----------
const TEST_MODE = /[?&]test(=|&|#|$)/.test(location.search);
if (TEST_MODE) { try { sessionStorage.removeItem('np-sha'); } catch (e) {} }   // always read the newest data

let _testsPromise = null;
/** Test songs (tests.json on the data branch); empty list when not in test mode or when none exist. */
function loadTests() {
  if (!TEST_MODE) return Promise.resolve([]);
  if (!_testsPromise) {
    _testsPromise = getJson('tests.json')
      .then(d => (d.songs || []).map(s => Object.assign({ test: 1, fid: '', artists: [] }, s)))
      .catch(() => []);
  }
  return _testsPromise;
}

let _basePromise = null;
function dataBase() {
  if (_basePromise) return _basePromise;
  if (IS_LOCAL) return (_basePromise = Promise.resolve(NP.DATA_BASE));
  const branchBase = NP.DATA_BASE;
  try {
    const saved = JSON.parse(sessionStorage.getItem('np-sha') || 'null');
    if (saved && Date.now() - saved.t < 60000) {
      return (_basePromise = Promise.resolve('https://raw.githubusercontent.com/' + DATA_REPO + '/' + saved.sha + '/'));
    }
  } catch (e) {}
  const ctrl = 'AbortController' in window ? new AbortController() : null;
  const timer = setTimeout(() => ctrl && ctrl.abort(), 2500);   // never let the API slow the page down
  _basePromise = fetch('https://api.github.com/repos/' + DATA_REPO + '/commits/' + DATA_BRANCH, {
    headers: { Accept: 'application/vnd.github.sha' },
    signal: ctrl ? ctrl.signal : undefined
  })
    .then(r => r.ok ? r.text() : Promise.reject(new Error('API ' + r.status)))
    .then(sha => {
      sha = sha.trim();
      if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('bad sha');
      try { sessionStorage.setItem('np-sha', JSON.stringify({ sha: sha, t: Date.now() })); } catch (e) {}
      return 'https://raw.githubusercontent.com/' + DATA_REPO + '/' + sha + '/';
    })
    .catch(() => branchBase)
    .finally(() => clearTimeout(timer));
  return _basePromise;
}

/** Fetches a JSON data file (once per page). */
const _jsonCache = {};
function getJson(path) {
  if (!_jsonCache[path]) {
    _jsonCache[path] = dataBase().then(base => {
      // the branch URL gets a 2-minute version tag; commit URLs are already unique
      const url = base + path + (base === NP.DATA_BASE && !IS_LOCAL ? '?v=' + Math.floor(Date.now() / 120000) : '');
      return fetch(url);
    }).then(r => {
      if (!r.ok) throw new Error(path + ': HTTP ' + r.status);
      return r.json();
    });
  }
  return _jsonCache[path];
}

/** Number -> Hebrew letters: 15 -> ט"ו, 787 -> תשפ"ז */
function gematria(n) {
  const units = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
  const tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
  const hundreds = ['', 'ק', 'ר', 'ש', 'ת', 'תק', 'תר', 'תש', 'תת', 'תתק'];
  n = n % 1000;
  let out = hundreds[Math.floor(n / 100)];
  let rest = n % 100;
  if (rest === 15) out += 'טו';
  else if (rest === 16) out += 'טז';
  else out += tens[Math.floor(rest / 10)] + units[rest % 10];
  return out.length > 1 ? out.slice(0, -1) + '"' + out.slice(-1) : out + "'";
}

const _hebFmt = new Intl.DateTimeFormat('he-u-ca-hebrew', { day: 'numeric', month: 'long', year: 'numeric' });
const _hebCache = {};

/** "2026-12-11" -> { day: "א'", month: "טבת", year: 'תשפ"ז', weekday: "יום שישי" } */
function heb(date) {
  if (_hebCache[date]) return _hebCache[date];
  const d = new Date(date + 'T12:00:00');
  const parts = {};
  _hebFmt.formatToParts(d).forEach(p => parts[p.type] = p.value);
  return (_hebCache[date] = {
    day: gematria(+parts.day),
    month: parts.month,
    year: gematria(+parts.year),
    weekday: d.toLocaleDateString('he-IL', { weekday: 'long' })
  });
}

/** ISO timestamp -> "YYYY-MM-DD" in Israel time (plain dates pass through) */
function localDate(v) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  return new Date(v).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
}

/** Main (Hebrew) date: "יום שישי, א' טבת" (+ year when asked) */
function fmtDate(date, withYear) {
  const h = heb(date);
  return h.weekday + ', ' + h.day + ' ' + h.month + (withYear ? ' ' + h.year : '');
}

/** Short Hebrew date: "א' טבת" */
function shortHeb(date) {
  const h = heb(date);
  return h.day + ' ' + h.month;
}

/** Secondary (civil) date: "11.12.2026" */
function civil(date, withYear) {
  const [y, m, d] = date.split('-');
  return (+d) + '.' + (+m) + (withYear === false ? '' : '.' + y);
}

/** Relative time in Hebrew: "לפני 5 דקות" */
function ago(iso) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'עכשיו';
  if (min < 60) return min === 1 ? 'לפני דקה' : 'לפני ' + min + ' דקות';
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? 'לפני שעה' : h === 2 ? 'לפני שעתיים' : 'לפני ' + h + ' שעות';
  const d = Math.round(h / 24);
  return d === 1 ? 'אתמול' : d === 2 ? 'לפני יומיים' : 'לפני ' + d + ' ימים';
}

function isNew(iso) {
  return iso && (Date.now() - new Date(iso).getTime()) < NP.NEW_HOURS * 3600 * 1000;
}

/** Lowercase, unify apostrophes, strip punctuation: used for search. */
function norm(t) {
  return String(t || '').toLowerCase()
    .replace(/[֑-ׇ]/g, '')
    .replace(/[׳’‘`´]/g, "'")
    .replace(/[^a-z0-9א-ת']+/g, ' ')
    .trim();
}

const isMobile = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

// ---------- Analytics (GoatCounter, optional) ----------

function gcReady() { return window.goatcounter && window.goatcounter.count; }
let _gcQueue = [];

function gcSend(data) {
  if (TEST_MODE) return;      // test visits never reach the statistics
  try {
    if (gcReady()) window.goatcounter.count(data);
    else _gcQueue.push(data);
  } catch (e) { /* analytics must never break the site */ }
}

/** Custom event (play, download, join...). */
function track(path, title) { gcSend({ path: path, title: title || path, event: true }); }

/** Page view: called on every route change, because the site never reloads. */
function trackPage(path, title) { gcSend({ path: path, title: title || path }); }

function loadAnalytics() {
  if (!NP.GOATCOUNTER_CODE) return;
  const s = document.createElement('script');
  s.async = true;
  s.src = '//gc.zgo.at/count.js';
  s.dataset.goatcounter = 'https://' + NP.GOATCOUNTER_CODE + '.goatcounter.com/count';
  s.dataset.goatcounterSettings = JSON.stringify({ no_onload: true });   // we count pages ourselves
  s.onload = () => { _gcQueue.splice(0).forEach(d => { try { window.goatcounter.count(d); } catch (e) {} }); };
  document.head.appendChild(s);
}

// ---------- Theme ----------

function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('np-theme', t); } catch (e) {}
  const b = qs('#themeBtn');
  if (b) b.textContent = t === 'light' ? '🌙' : '☀️';
}
(function initTheme() {
  let t = 'dark';
  try { t = localStorage.getItem('np-theme') || 'dark'; } catch (e) {}
  document.documentElement.dataset.theme = t;
})();

// ---------- Shell: header, footer, now-playing bar ----------

const NAV = [
  ['#/', 'בית', 'home'],
  ['#/archive', 'ארכיון', 'archive'],
  ['#/artists', 'זמרים', 'artists'],
  ['#/albums', 'אלבומים', 'albums'],
  ['#/search', 'חיפוש', 'search'],
  ['#/favorites', '★ מועדפים', 'favorites'],
  ['#/join', 'הצטרפות', 'join'],
  ['#/contact', 'צור קשר', 'contact']
];

// Small line icons, one per tab (colored in CSS per tab)
const NAV_ICONS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10h14V9M10 13h4"/>',
  artists: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  albums: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  join: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  contact: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'
};
const navIcon = key => NAV_ICONS[key] ? `<svg viewBox="0 0 24 24" aria-hidden="true">${NAV_ICONS[key]}</svg>` : '';

/** Builds header and footer once. The page content lives in #view and is swapped by the router. */
function renderShell() {
  const header = document.createElement('header');
  header.className = 'site-header';
  header.innerHTML = `
    <div class="wrap bar">
      <a class="brand" href="#/"><img src="logo.png" alt=""><span>NOW PLAYING</span>
        <span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span></a>
      <button class="icon-btn menu-btn" id="menuBtn" aria-label="תפריט">☰</button>
      <nav class="nav" id="nav">${NAV.map(([href, label, key]) =>
        `<a href="${href}" data-nav="${key}">${navIcon(key)}${label}</a>`).join('')}</nav>
      <button class="icon-btn" id="themeBtn" aria-label="מצב תצוגה"></button>
    </div>`;
  document.body.prepend(header);

  const footer = document.createElement('footer');
  footer.className = 'site-footer';
  footer.innerHTML = `<div class="wrap">
      <div>NOW PLAYING · מתנגן כעת · <span class="badge">חינמי לחלוטין</span></div>
      <div>קו טלפוני: <a href="tel:${NP.PHONE.replace(/-/g, '')}">${NP.PHONE}</a></div>
      <div class="muted">בקרוב: צינתוקים על עדכונים חדשים</div>
    </div>`;
  document.body.appendChild(footer);

  qs('#menuBtn').onclick = () => qs('#nav').classList.toggle('open');
  qs('#themeBtn').onclick = () => applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  applyTheme(document.documentElement.dataset.theme);
  loadAnalytics();
  if (TEST_MODE) {
    const bar = document.createElement('div');
    bar.className = 'test-bar';
    bar.innerHTML = '<b>מצב בדיקה</b> · מוצגים גם שירי הבדיקה, בלי סטטיסטיקה · <a href="' + location.pathname + location.hash + '">יציאה</a>';
    document.body.prepend(bar);
  }
}

function setActiveNav(key) {
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === key));
  const nav = qs('#nav');
  if (nav) nav.classList.remove('open');
}

// ---------- Song cards and the Drive player ----------

const driveDownload = id => 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(id);
const drivePreview = id => 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/preview';

let _artistNames = {};   // id -> display name, filled by loadArtistNames()
function loadArtistNames() {
  return getJson('artists.json').then(list => {
    list.forEach(a => _artistNames[a.id] = a.name);
    return list;
  }).catch(() => []);
}

// ---------- Favorites (stored in this browser only; login may come later) ----------

const FAV_KEY = 'np-favs';
let _favs = null;
const _songReg = {};          // id -> song object, so a star can store a snapshot of the song

function favs() {
  if (!_favs) {
    try { _favs = JSON.parse(localStorage.getItem(FAV_KEY) || 'null'); } catch (e) { _favs = null; }
    if (!_favs || typeof _favs !== 'object') _favs = {};
    _favs.artists = _favs.artists || {};     // id -> { name, since }
    _favs.songs = _favs.songs || {};         // id -> snapshot
    _favs.notified = _favs.notified || [];   // song ids already announced
  }
  return _favs;
}
function saveFavs() { try { localStorage.setItem(FAV_KEY, JSON.stringify(_favs)); } catch (e) {} }
const isFavArtist = id => !!favs().artists[id];
const isFavSong = id => !!favs().songs[id];

function toggleFavArtist(id, name) {
  const f = favs();
  if (f.artists[id]) delete f.artists[id];
  else f.artists[id] = { name: name || _artistNames[id] || '', since: new Date().toISOString() };
  saveFavs();
  track((f.artists[id] ? 'fav/artist/' : 'unfav/artist/') + id, 'מועדף: זמר');
}

function toggleFavSong(id) {
  const f = favs();
  if (f.songs[id]) delete f.songs[id];
  else {
    const s = _songReg[id];
    if (!s) return;
    f.songs[id] = { id: s.id, title: s.title, artist: s.artist || '', artists: s.artists || [], date: s.date, time: s.time || '',
      thumb: s.thumb || '', fid: s.fid, test: s.test ? 1 : 0, added: Date.now() };
  }
  saveFavs();
  track((f.songs[id] ? 'fav/song/' : 'unfav/song/') + id, 'מועדף: שיר');
}

const starSong = id => `<button class="star${isFavSong(id) ? ' on' : ''}" data-act="favsong" aria-label="מועדף" title="שיר מועדף">★</button>`;
const starArtist = (id, name) => id
  ? `<button class="star small${isFavArtist(id) ? ' on' : ''}" data-act="favartist" data-aid="${esc(id)}" data-aname="${esc(name || '')}" aria-label="זמר מועדף" title="זמר מועדף">★</button>`
  : '';

/** Redraws every star on screen after a change. */
function refreshStars() {
  document.querySelectorAll('[data-act="favsong"]').forEach(b => {
    const card = b.closest('.song');
    b.classList.toggle('on', !!card && isFavSong(card.dataset.id));
  });
  document.querySelectorAll('[data-act="favartist"]').forEach(b => b.classList.toggle('on', isFavArtist(b.dataset.aid)));
}

// ---------- Download all songs of a list ----------
// Drive files cannot be zipped in the browser (cross-origin), so the files are downloaded one after another.

let _dlList = [], _dlLabel = '', _dlKind = 'day', _dlRun = null;

const DL_ARTIST_MAX = 15;      // artist folder: at most this many songs
const DL_DAY_QUOTA = 3;        // day/album folders: no song limit, but this many folder downloads per day
const DL_KEY = 'np-dlquota';

/*
 * Folder downloads are limited so nobody drains Drive's download quota.
 * A static site cannot see the visitor's IP address, so the daily quota is kept per browser.
 * Single-song downloads are not limited.
 */
function dlQuota() {
  const today = localDate(new Date().toISOString());
  let st = null;
  try { st = JSON.parse(localStorage.getItem(DL_KEY) || 'null'); } catch (e) {}
  if (!st || st.date !== today) st = { date: today, n: 0 };
  return st;
}
function dlQuotaUse() { const st = dlQuota(); st.n++; try { localStorage.setItem(DL_KEY, JSON.stringify(st)); } catch (e) {} }
const dlQuotaLeft = () => Math.max(0, DL_DAY_QUOTA - dlQuota().n);

function dlAllButton() {
  if (!_dlList.length) return '';
  if (_dlKind === 'artist') {
    const n = Math.min(_dlList.length, DL_ARTIST_MAX);
    return `<button class="btn alt small" data-act="dlall">⬇ הורדת התיקייה (${n} שירים${_dlList.length > n ? ', הכי חדשים' : ''})</button>`;
  }
  return `<button class="btn alt small" data-act="dlall">⬇ הורדת כל השירים (${_dlList.length})</button>`;
}

/** Remembers the songs of the current page; kind is 'day', 'album' or 'artist'. Fills the #dlAllBox slot. */
function setDownloadAll(songs, label, kind) {
  _dlList = songs.filter(s => driveFid(s));
  _dlLabel = label || '';
  _dlKind = kind || 'day';
  const box = document.getElementById('dlAllBox');
  if (box) box.innerHTML = dlAllButton();
}

function stopDownloadAll() {
  if (_dlRun) { _dlRun.cancel = true; _dlRun = null; }
  const t = document.getElementById('dlToast'); if (t) t.remove();
  const box = document.getElementById('dlAllBox');
  if (box) box.innerHTML = dlAllButton();
}

function downloadAll() {
  if (!_dlList.length || _dlRun) return;
  const list = (_dlKind === 'artist' ? _dlList.slice(0, DL_ARTIST_MAX) : _dlList.slice());
  const perDay = _dlKind !== 'artist';
  if (perDay && !dlQuotaLeft()) { dlNote('היום כבר הורדת ' + DL_DAY_QUOTA + ' תיקיות. אפשר שוב מחר, ושירים בודדים תמיד אפשר להוריד'); return; }
  if (!confirm('להוריד ' + list.length + ' שירים?' + (perDay ? '\nנותרו ' + dlQuotaLeft() + ' הורדות תיקייה להיום.' : '') + '\nאם הדפדפן ישאל, יש לאשר הורדות מרובות.')) return;

  const run = { cancel: false };
  _dlRun = run;
  if (perDay) dlQuotaUse();
  track('downloadall/' + _dlLabel, 'הורדת תיקייה: ' + _dlLabel);
  const toast = document.createElement('div');
  toast.id = 'dlToast'; toast.className = 'dl-toast';
  toast.innerHTML = '<span id="dlText"></span><button class="btn alt small" id="dlStop">ביטול</button>';
  document.body.appendChild(toast);
  document.getElementById('dlStop').onclick = stopDownloadAll;

  const frame = document.createElement('iframe');
  frame.style.display = 'none';
  document.body.appendChild(frame);
  let i = 0;
  (function next() {
    if (run.cancel) { frame.remove(); return; }
    const t = document.getElementById('dlText');
    if (i >= list.length) {
      if (t) t.textContent = 'הסתיים: ' + list.length + ' שירים';
      setTimeout(() => { frame.remove(); if (_dlRun === run) stopDownloadAll(); }, 2500);
      return;
    }
    if (t) t.textContent = 'מוריד ' + (i + 1) + ' מתוך ' + list.length + ': ' + list[i].title;
    frame.src = driveDownload(driveFid(list[i]));
    i++;
    setTimeout(next, 1800);
  })();
}

function dlNote(text) {
  let n = document.getElementById('dlNote');
  if (!n) { n = document.createElement('div'); n.id = 'dlNote'; n.className = 'dl-toast'; document.body.appendChild(n); }
  n.textContent = text;
  clearTimeout(dlNote._t);
  dlNote._t = setTimeout(() => n.remove(), 4000);
}

// ---------- Albums: 5+ songs by one artist on one release day ----------

const albumKey = s => (s.artists && s.artists[0]) ? s.artists[0] : (s.artist ? 'n-' + norm(s.artist) : '');
const ALBUM_MIN = 5, ALBUM_FULL = 9;
const ALBUM_FRESH_HOURS = 48;   // an album is called "new" only for this long after its latest song

/** Groups songs by release day and artist: 5-8 songs = mini album, 9+ = album. */
function detectAlbums(songs) {
  const groups = {};
  songs.forEach(s => {
    const k = albumKey(s);
    if (!k || !s.date) return;
    const g = groups[s.date + '|' + k] || (groups[s.date + '|' + k] = { date: s.date, key: k, songs: [] });
    g.songs.push(s);
  });
  return Object.values(groups).filter(g => g.songs.length >= ALBUM_MIN).map(g => {
    const first = g.songs[0];
    const name = (g.key.indexOf('n-') !== 0 && _artistNames[g.key]) || first.artist || '';
    const newest = g.songs.reduce((m, x) => Math.max(m, Date.parse(x.created) || 0), 0);
    return { date: g.date, key: g.key, artist: name, songs: g.songs, count: g.songs.length,
             kind: g.songs.length >= ALBUM_FULL ? 'album' : 'mini',
             fresh: newest > 0 && (Date.now() - newest) < ALBUM_FRESH_HOURS * 3600 * 1000 };
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
const albumLabel = a => (a.kind === 'album' ? 'אלבום' : 'מיני אלבום') + (a.fresh ? ' חדש' : '');
const albumHref = a => '#/album/' + a.date + '/' + encodeURIComponent(a.key);

// ---------- Song cards ----------

const driveFid = s => (s.fid !== undefined ? s.fid : s.id);   // test songs may have no audio file

/** Shared attributes: every card (list, tile, feature) is a ".song" so one click handler serves all. */
function songAttrs(s, cls, style) {
  _songReg[s.id] = s;
  const playing = PLAYER.id === s.id ? ' playing' : '';
  return `class="song ${cls || ''}${playing}" id="s-${esc(s.id)}" data-id="${esc(s.id)}" data-title="${esc(s.title)}" data-fid="${esc(driveFid(s))}"${style ? ` style="${style}"` : ''}`;
}
const playLabel = s => (PLAYER.id === s.id ? '■' : '▶');
const dlLink = (s, cls) => driveFid(s)
  ? `<a class="${cls}" data-act="dl" href="${driveDownload(driveFid(s))}" rel="noopener">⬇ הורדה</a>` : '';
const testTag = s => s.test ? '<span class="test-tag">בדיקה</span>' : '';
const newTag = s => isNew(s.created) ? '<span class="new-tag">חדש!</span>' : '';

function artistOf(s) {
  const id = s.artists && s.artists[0];
  return { id: id, name: s.artist || (id && _artistNames[id]) || '' };
}
function artistLink(s) {
  const a = artistOf(s);
  if (!a.name) return '';
  return a.id ? `<a href="#/artist/${encodeURIComponent(a.id)}">${esc(a.name)}</a>${starArtist(a.id, a.name)}` : esc(a.name);
}

/** Compact list row: used for older days, search, artist and favorites pages. */
function songCard(s, opts) {
  opts = opts || {};
  const when = opts.showDate
    ? `<a href="#/day/${s.date}/${encodeURIComponent(s.id)}">${esc(shortHeb(s.date))}</a> · ${esc(s.time || '')}`
    : esc(s.time || '');
  const thumb = s.thumb
    ? `<img class="thumb" src="${esc(s.thumb)}" alt="" loading="lazy">`
    : `<div class="thumb">♪</div>`;
  const al = artistLink(s);
  return `<article ${songAttrs(s, '', `animation-delay:${Math.min(opts.index || 0, 12) * 0.04}s`)}>
    <div class="row">
      ${thumb}
      <div class="info">
        <div class="title">${esc(s.title)}${newTag(s)}${testTag(s)}</div>
        <div class="meta">${al ? `<span>${al}</span>` : ''}<span>${when}</span></div>
      </div>
      <div class="actions">
        ${starSong(s.id)}
        <button class="btn play-btn" data-act="play" aria-label="נגן">${playLabel(s)}</button>
        ${dlLink(s, 'btn alt small')}
      </div>
    </div>
  </article>`;
}

/** Cover for tiles and the feature: the YouTube thumbnail when we have one, else a colored initial. */
function coverStyle(s) {
  return s.thumb ? `background-image:url('${esc(s.thumb)}')` : '';
}
function coverInner(s) {
  if (s.thumb) return '';
  const name = artistOf(s).name || s.title || '';
  return `<span class="initial">${esc(Array.from(name.replace(/[^\p{L}\p{N}]/gu, ''))[0] || '♪')}</span>`;
}

/** Square card for a horizontal scroller. */
function songTile(s, opts) {
  opts = opts || {};
  const al = artistLink(s);
  return `<article ${songAttrs(s, 'tile-song', `animation-delay:${Math.min(opts.index || 0, 12) * 0.05}s`)}>
    <div class="cover" style="${coverStyle(s)}">
      ${coverInner(s)}
      <button class="btn play-btn" data-act="play" aria-label="נגן">${playLabel(s)}</button>
      ${starSong(s.id)}
      ${newTag(s)}${testTag(s)}
    </div>
    <div class="t" title="${esc(s.title)}">${esc(s.title)}</div>
    <div class="a">${al}</div>
  </article>`;
}

/** Big banner for the newest song. */
function songFeature(s) {
  const al = artistLink(s);
  return `<article ${songAttrs(s, 'feature')}>
    <div class="fbg" style="${coverStyle(s)}"></div>
    <div class="fbody">
      <div class="cover" style="${coverStyle(s)}">${coverInner(s)}</div>
      <div class="finfo">
        <div class="fkicker"><span class="fire">✦ הכי חדש</span> · ${esc(ago(s.created))} ${testTag(s)}</div>
        <h2 class="ftitle" title="${esc(s.title)}">${esc(s.title)}</h2>
        <div class="fartist">${al}</div>
        <div class="btn-row" style="justify-content:flex-start;margin-top:12px">
          <button class="btn" data-act="play">${playLabel(s) === '■' ? '■ עצור' : '▶ נגן עכשיו'}</button>
          ${dlLink(s, 'btn alt')}
          ${starSong(s.id)}
        </div>
      </div>
    </div>
  </article>`;
}

/** Banner for a new album or mini album. */
function albumBanner(a) {
  const thumbs = a.songs.filter(x => x.thumb).slice(0, 1)[0];
  return `<a class="album-banner" href="${albumHref(a)}">
    <span class="ab-icon">💿</span>
    <span class="ab-text">
      <b>${albumLabel(a)}</b>
      <span>${esc(a.artist)} · ${a.count} שירים</span>
    </span>
    <span class="ab-go">לשירי האלבום ←</span>
  </a>`;
}

/** search.json row [id, artist, title, date, time, artistIds, size] -> song object */
function rowToSong(r) {
  if (r[7]) return r[7];
  return { id: r[0], artist: r[1], title: r[2], date: r[3], time: r[4], artists: r[5] || [] };
}

/*
 * One global player. It lives outside #view, so changing page never touches it.
 * - Floating round button in the corner (logo + equalizer) with a small close badge.
 * - Click the button: a small panel grows out of it with the cropped Drive player.
 * - Click again: the panel folds back, the song keeps playing (the iframe stays in the page).
 * - Close badge: removes the iframe, which stops the audio.
 */
const PLAYER = { id: null, title: '', open: false, big: false, openY: 0, dock: { x: 16, y: 76 } };

const DOCK_KEY = 'np-dock';
const DOCK_SIZE = 60;
const BASE_W = 340;            // width the Drive player was measured at (crop values 404/99/207)

function loadDock() {
  try {
    const d = JSON.parse(localStorage.getItem(DOCK_KEY) || 'null');
    if (d && isFinite(d.x) && isFinite(d.y)) return d;
  } catch (e) {}
  return { x: 16, y: 76 };      // default: top-left, just under the header
}
function saveDock() { try { localStorage.setItem(DOCK_KEY, JSON.stringify(PLAYER.dock)); } catch (e) {} }

function clampDock() {
  const d = PLAYER.dock;
  d.x = Math.min(Math.max(4, d.x), Math.max(4, window.innerWidth - DOCK_SIZE - 4));
  d.y = Math.min(Math.max(4, d.y), Math.max(4, window.innerHeight - DOCK_SIZE - 4));
}

function placeDock() {
  clampDock();
  const el = qs('#npDock');
  el.style.left = PLAYER.dock.x + 'px';
  el.style.top = PLAYER.dock.y + 'px';
}

/** Puts the panel next to the button (or centered when enlarged); it grows out of the button. */
function placePanel() {
  const panel = qs('#npPanel');
  if (!panel) return;
  const vw = window.innerWidth, vh = window.innerHeight;
  const pw = panel.offsetWidth, ph = panel.offsetHeight;
  const d = PLAYER.dock;
  const cx = d.x + DOCK_SIZE / 2, cy = d.y + DOCK_SIZE / 2;
  let left, top;
  if (PLAYER.big) {
    left = (vw - pw) / 2;
    top = (vh - ph) / 2;
  } else {
    left = Math.min(Math.max(8, d.x), Math.max(8, vw - pw - 8));
    top = cy < vh / 2 ? d.y + DOCK_SIZE + 10 : d.y - ph - 10;
    top = Math.min(Math.max(8, top), Math.max(8, vh - ph - 8));
  }
  panel.style.left = left + 'px';
  panel.style.top = top + 'px';
  panel.style.transformOrigin = (cx - left) + 'px ' + (cy - top) + 'px';
}

/** Enlarged mode shows the same crop scaled up; normal mode uses the plain crop. */
function applyScale() {
  const crop = qs('#npCrop');
  const frame = crop && crop.firstElementChild;
  if (!frame || frame.tagName !== 'IFRAME') return;
  if (PLAYER.big) {
    const k = crop.clientWidth / BASE_W;
    crop.style.height = Math.round(207 * k) + 'px';
    frame.style.cssText = 'width:' + BASE_W + 'px;height:404px;margin:0;transform-origin:top right;' +
      'transform:translateY(' + Math.round(-99 * k) + 'px) scale(' + k + ')';
  } else {
    crop.style.height = '';
    frame.style.cssText = '';
  }
}

function ensurePlayerDom() {
  if (qs('#npDock')) return;
  PLAYER.dock = loadDock();
  const box = document.createElement('div');
  box.id = 'npPlayer';
  box.innerHTML = `
    <div class="np-backdrop" id="npBackdrop"></div>
    <div class="np-panel" id="npPanel" aria-hidden="true">
      <div class="np-panel-head">
        <span class="np-title" id="npTitle"></span>
        <button class="np-big" id="npBig" aria-label="הגדלה">⛶</button>
      </div>
      <div class="player-crop" id="npCrop"></div>
    </div>
    <div class="np-dock" id="npDock">
      <button class="np-fab" id="npFab" aria-label="נגן">
        <img src="logo.png" alt="">
        <span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      </button>
      <button class="np-x" id="npX" aria-label="כיבוי הנגן">✕</button>
    </div>`;
  document.body.appendChild(box);
  placeDock();

  // drag the button anywhere; a short press without movement toggles the panel
  const fab = qs('#npFab');
  let start = null;
  fab.addEventListener('pointerdown', e => {
    start = { px: e.clientX, py: e.clientY, x: PLAYER.dock.x, y: PLAYER.dock.y, moved: false };
    try { fab.setPointerCapture(e.pointerId); } catch (err) {}
  });
  fab.addEventListener('pointermove', e => {
    if (!start) return;
    const dx = e.clientX - start.px, dy = e.clientY - start.py;
    if (!start.moved && Math.hypot(dx, dy) < 6) return;
    if (!start.moved) { start.moved = true; if (PLAYER.open) setPanel(false); fab.classList.add('drag'); }
    PLAYER.dock.x = start.x + dx;
    PLAYER.dock.y = start.y + dy;
    placeDock();
  });
  const end = () => {
    if (!start) return;
    const moved = start.moved;
    start = null;
    fab.classList.remove('drag');
    if (moved) saveDock(); else setPanel(!PLAYER.open);
  };
  fab.addEventListener('pointerup', end);
  fab.addEventListener('pointercancel', () => { start = null; fab.classList.remove('drag'); });
  fab.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPanel(!PLAYER.open); } });

  qs('#npX').onclick = stopPlayer;
  qs('#npBig').onclick = () => {
    PLAYER.big = !PLAYER.big;
    qs('#npPanel').classList.toggle('big', PLAYER.big);
    qs('#npBackdrop').classList.toggle('on', PLAYER.big && PLAYER.open);
    qs('#npBig').textContent = PLAYER.big ? '⤡' : '⛶';
    applyScale();
    placePanel();
  };

  // click anywhere else on the page, or scroll it, and the panel folds back into the button
  document.addEventListener('pointerdown', e => {
    PLAYER.openAtDown = PLAYER.open;      // lets a click on the playing song tell "was open" from "was folded"
    if (!PLAYER.open) return;
    if (e.target.closest('#npPanel, #npDock, [data-act="play"]')) return;
    setPanel(false);
  });
  window.addEventListener('scroll', () => {
    if (PLAYER.open && !PLAYER.big && Math.abs(window.scrollY - PLAYER.openY) > 30) setPanel(false);
  }, { passive: true });
  window.addEventListener('resize', () => { placeDock(); if (PLAYER.open) { applyScale(); placePanel(); } });
}

function setPanel(open) {
  PLAYER.open = open;
  const panel = qs('#npPanel');
  if (!panel) return;
  if (open) {
    PLAYER.openY = window.scrollY;
    placePanel();
    applyScale();
    placePanel();
  }
  if (!open && PLAYER.big) {              // folding always returns to the normal size
    PLAYER.big = false;
    panel.classList.remove('big');
    qs('#npBig').textContent = '⛶';
    applyScale();
  }
  panel.classList.toggle('open', open);
  panel.setAttribute('aria-hidden', open ? 'false' : 'true');
  qs('#npBackdrop').classList.toggle('on', open && PLAYER.big);
}

/** Refreshes the play/stop look of the cards currently on screen. */
function markPlaying() {
  document.querySelectorAll('.song').forEach(card => {
    const on = card.dataset.id === PLAYER.id;
    card.classList.toggle('playing', on);
    const b = card.querySelector('[data-act="play"]');
    if (b) b.textContent = on ? '■' : '▶';
  });
}

function playSong(id, title, fid) {
  ensurePlayerDom();
  if (PLAYER.id === id) {                 // same song: just show/hide the panel
    setPanel(!PLAYER.open);
    return;
  }
  PLAYER.id = id;
  PLAYER.title = title;
  qs('#npTitle').textContent = title;
  qs('#npCrop').innerHTML = fid
    ? `<iframe src="${drivePreview(fid)}" allow="autoplay" title="${esc(title)}"></iframe>`
    : '<div class="np-noaudio">שיר בדיקה בלי קובץ שמע</div>';
  qs('#npPlayer').classList.add('active');
  placeDock();
  setPanel(true);
  markPlaying();
  track('play/' + id, 'נגינה: ' + title);
}

function stopPlayer() {
  const crop = qs('#npCrop');
  if (crop) crop.innerHTML = '';          // removing the iframe stops the audio
  PLAYER.id = null;
  PLAYER.title = '';
  PLAYER.big = false;
  qs('#npPanel').classList.remove('big');
  qs('#npBig').textContent = '⛶';
  setPanel(false);
  const box = qs('#npPlayer');
  if (box) box.classList.remove('active');
  markPlaying();
}

// One delegated listener for every song list on every page
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) {
    // a click on the song itself (not on a link, button or field) acts like its play button
    const card = e.target.closest('.song');
    if (card && !e.target.closest('a, button, input, select, textarea, label, iframe')) {
      // a song that is already playing: the click opens or closes the small player; only the ■ button stops it
      if (PLAYER.id === card.dataset.id) {
        if (!PLAYER.openAtDown) setPanel(true);      // it was folded: open; if it was open, the pointerdown already folded it
      } else playSong(card.dataset.id, card.dataset.title, card.dataset.fid);
    }
    return;
  }
  const act = btn.dataset.act;
  if (act === 'dlall') { downloadAll(); return; }
  if (act === 'favartist') {                       // may sit inside a link: never navigate
    e.preventDefault(); e.stopPropagation();
    toggleFavArtist(btn.dataset.aid, btn.dataset.aname);
    refreshStars();
    if (typeof onFavsChanged === 'function') onFavsChanged();
    return;
  }
  const card = btn.closest('.song');
  if (!card) return;
  if (act === 'favsong') {
    e.preventDefault();
    toggleFavSong(card.dataset.id);
    refreshStars();
    if (typeof onFavsChanged === 'function') onFavsChanged();
    return;
  }
  if (act === 'play') {
    if (PLAYER.id === card.dataset.id) stopPlayer();      // the ■ button stops the song and the floating player
    else playSong(card.dataset.id, card.dataset.title, card.dataset.fid);
  }
  if (act === 'dl') track('download/' + card.dataset.id, 'הורדה: ' + card.dataset.title);
});

function skeletons(n) {
  return Array.from({ length: n }, () => '<div class="skeleton"></div>').join('');
}

function showError(el, err) {
  // the technical reason is shown small, to help diagnose problems
  el.innerHTML = `<div class="empty">לא הצלחנו לטעון את הנתונים כרגע. נסו לרענן בעוד רגע.
    <br><small style="opacity:.6" dir="ltr">${esc(err && err.message || err)}</small></div>`;
  console.error(err);
}

/** Animated counter for the home page stats. */
function countUp(el, target) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) { el.textContent = target.toLocaleString('he-IL'); return; }
  const start = performance.now();
  const dur = 1200;
  function step(now) {
    const p = Math.min(1, (now - start) / dur);
    el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3))).toLocaleString('he-IL');
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

// ---------- Mailing lists (Google Groups) ----------

/**
 * Link that opens a message to the group address.
 * Desktop: Gmail web compose ("+" must be encoded as %2B there).
 * Mobile: mailto (opens the mail app).
 */
function groupMailLink(listIds, action, subject, body) {
  const addrs = listIds.map(id => id + '+' + action + '@googlegroups.com');
  if (isMobile()) {
    return 'mailto:' + addrs.join(',') + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  }
  return 'https://mail.google.com/mail/?view=cm&fs=1&to=' + addrs.map(a => a.replace('+', '%2B')).join(',') +
    '&su=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
}
