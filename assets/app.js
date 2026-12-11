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

function track(path, title) {
  try {
    if (window.goatcounter && window.goatcounter.count) {
      window.goatcounter.count({ path: path, title: title || path, event: true });
    }
  } catch (e) { /* analytics must never break the site */ }
}

function loadAnalytics() {
  if (!NP.GOATCOUNTER_CODE) return;
  const s = document.createElement('script');
  s.async = true;
  s.src = '//gc.zgo.at/count.js';
  s.dataset.goatcounter = 'https://' + NP.GOATCOUNTER_CODE + '.goatcounter.com/count';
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
  ['index.html', 'בית'],
  ['archive.html', 'ארכיון'],
  ['artists.html', 'זמרים'],
  ['search.html', 'חיפוש'],
  ['join.html', 'הצטרפות'],
  ['contact.html', 'צור קשר']
];

function renderShell(active) {
  const header = document.createElement('header');
  header.className = 'site-header';
  header.innerHTML = `
    <div class="wrap bar">
      <a class="brand" href="index.html"><img src="logo.png" alt=""><span>NOW PLAYING</span>
        <span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span></a>
      <button class="icon-btn menu-btn" id="menuBtn" aria-label="תפריט">☰</button>
      <nav class="nav" id="nav">${NAV.map(([href, label]) =>
        `<a href="${href}" class="${href === active ? 'active' : ''}">${label}</a>`).join('')}</nav>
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

/**
 * Song card HTML. Accepts a full song object (from day/recent files)
 * or a compact search row converted by rowToSong().
 */
function songCard(s, opts) {
  opts = opts || {};
  const artistId = s.artists && s.artists[0];
  const artistLabel = s.artist || (artistId && _artistNames[artistId]) || '';
  const artistHtml = artistLabel
    ? (artistId ? `<a href="artist.html?id=${encodeURIComponent(artistId)}">${esc(artistLabel)}</a>` : esc(artistLabel))
    : '';
  const when = opts.showDate
    ? `<a href="day.html?d=${s.date}#s-${encodeURIComponent(s.id)}">${esc(shortHeb(s.date))}</a> · ${esc(s.time || '')}`
    : esc(s.time || '');
  const thumb = s.thumb
    ? `<img class="thumb" src="${esc(s.thumb)}" alt="" loading="lazy">`
    : `<div class="thumb">♪</div>`;
  const delay = Math.min(opts.index || 0, 12) * 0.04;

  return `<article class="song" id="s-${esc(s.id)}" data-id="${esc(s.id)}" data-title="${esc(s.title)}" style="animation-delay:${delay}s">
    <div class="row">
      ${thumb}
      <div class="info">
        <div class="title">${esc(s.title)}${isNew(s.created) ? '<span class="new-tag">חדש!</span>' : ''}</div>
        <div class="meta">${artistHtml ? `<span>${artistHtml}</span>` : ''}<span>${when}</span></div>
      </div>
      <div class="actions">
        <button class="btn play-btn" data-act="play" aria-label="נגן">▶</button>
        <a class="btn alt small" data-act="dl" href="${driveDownload(s.id)}" rel="noopener">⬇ הורדה</a>
      </div>
    </div>
  </article>`;
}

/** search.json row [id, artist, title, date, time, artistIds, size] -> song object */
function rowToSong(r) {
  return { id: r[0], artist: r[1], title: r[2], date: r[3], time: r[4], artists: r[5] || [] };
}

let _barObserver = null;

/** One open player at a time: removing the iframe stops the audio. */
function closePlayer() {
  document.querySelectorAll('.song.playing').forEach(card => {
    card.classList.remove('playing');
    const crop = card.querySelector('.player-crop');
    if (crop) crop.remove();
    card.querySelector('[data-act="play"]').textContent = '▶';
  });
  const bar = qs('#nowBar');
  if (bar) bar.remove();
  if (_barObserver) { _barObserver.disconnect(); _barObserver = null; }
}

function openPlayer(card) {
  const wasOpen = card.classList.contains('playing');
  closePlayer();
  if (wasOpen) return;

  const id = card.dataset.id;
  const title = card.dataset.title;
  const crop = document.createElement('div');
  crop.className = 'player-crop';
  crop.innerHTML = `<iframe src="${drivePreview(id)}" allow="autoplay" title="${esc(title)}"></iframe>`;
  card.appendChild(crop);
  card.classList.add('playing');
  card.querySelector('[data-act="play"]').textContent = '■';

  const bar = document.createElement('div');
  bar.className = 'now-bar';
  bar.id = 'nowBar';
  bar.innerHTML = `<span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
    <span class="t">${esc(title)}</span>
    <button class="btn small alt" id="nowClose">✕ סגור</button>`;
  document.body.appendChild(bar);
  bar.querySelector('.t').onclick = () => card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  qs('#nowClose').onclick = closePlayer;

  // Show the bar only while the playing card is off-screen, so it never covers the player
  bar.classList.add('hidden');
  if ('IntersectionObserver' in window) {
    _barObserver = new IntersectionObserver(entries => {
      const b = qs('#nowBar');
      if (b) b.classList.toggle('hidden', entries[0].isIntersecting);
    });
    _barObserver.observe(card);
  }

  track('play/' + id, 'נגינה: ' + title);
}

// One delegated listener for every song list on every page
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const card = btn.closest('.song');
  if (!card) return;
  if (btn.dataset.act === 'play') openPlayer(card);
  if (btn.dataset.act === 'dl') track('download/' + card.dataset.id, 'הורדה: ' + card.dataset.title);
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
