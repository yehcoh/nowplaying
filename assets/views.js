/* ===== NOW PLAYING - router and page views (single page app) =====
 * Routes use the URL hash, so GitHub Pages needs no server rules:
 *   #/                 home
 *   #/day/2026-12-10   a day            #/day/2026-12-10/<songId>   a day, scrolled to one song
 *   #/archive          #/artists        #/artist/<id>
 *   #/search?q=...     #/join           #/contact
 */

const view = () => qs('#view');
let _stopBubbles = null;
let _routeToken = 0;          // lets a slow view notice that the user already moved on

// ---------- Data helpers ----------

/** Songs of the last few days (recent.json). Test songs are merged in later when ?test is on. */
async function getRecent() {
  const [recent, tests] = await Promise.all([getJson('recent.json'), loadTests()]);
  return (recent.songs || []).concat(tests);
}

// ---------- Router ----------

const ROUTES = [
  { re: /^$/, key: 'home', fn: viewHome },
  { re: /^day\/(\d{4}-\d{2}-\d{2})(?:\/([^/]+))?$/, key: 'archive', fn: viewDay },
  { re: /^archive$/, key: 'archive', fn: viewArchive },
  { re: /^artists$/, key: 'artists', fn: viewArtists },
  { re: /^artist\/([^/]+)$/, key: 'artists', fn: viewArtist },
  { re: /^search$/, key: 'search', fn: viewSearch },
  { re: /^album\/(\d{4}-\d{2}-\d{2})\/([^/]+)$/, key: 'albums', fn: viewAlbum },
  { re: /^albums$/, key: 'albums', fn: viewAlbums },
  { re: /^favorites$/, key: 'favorites', fn: viewFavorites },
  { re: /^join$/, key: 'join', fn: viewJoin },
  { re: /^contact$/, key: 'contact', fn: viewContact }
];

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query] = raw.split('?');
  return { path: decodeURIComponent(path || ''), query: new URLSearchParams(query || '') };
}

function route() {
  const { path, query } = parseHash();
  const token = ++_routeToken;
  if (_stopBubbles) { _stopBubbles(); _stopBubbles = null; }

  let hit = null;
  for (const r of ROUTES) {
    const m = path.match(r.re);
    if (m) { hit = { r, args: m.slice(1) }; break; }
  }
  if (!hit) hit = { r: ROUTES[0], args: [] };

  setActiveNav(hit.r.key);
  document.title = 'NOW PLAYING · מתנגן כעת';
  view().innerHTML = '';
  window.scrollTo(0, 0);
  trackPage('/' + (path || 'home'), document.title);

  Promise.resolve(hit.r.fn(view(), hit.args, query, token))
    .then(() => markPlaying())
    .catch(err => { if (token === _routeToken) showError(view(), err); });
}

window.addEventListener('hashchange', route);

/** True while the given token is still the current page. */
const alive = token => token === _routeToken;

// ---------- Home ----------

function startBubbles() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  const box = document.createElement('div');
  box.className = 'bubbles';
  const count = window.innerWidth < 600 ? 10 : 18;
  for (let i = 0; i < count; i++) {
    const img = document.createElement('img');
    img.src = 'logo.png';
    img.alt = '';
    const size = 30 + Math.random() * 70;
    const dur = 14 + Math.random() * 14;
    img.style.width = img.style.height = size + 'px';
    img.style.left = (Math.random() * 130 - 35) + '%';
    img.style.animationDuration = dur + 's';
    img.style.animationDelay = (-Math.random() * dur) + 's';
    img.style.setProperty('--o', (0.12 + Math.random() * 0.18).toFixed(2));
    img.style.setProperty('--rot', (Math.random() > .5 ? '' : '-') + Math.round(90 + Math.random() * 270) + 'deg');
    img.style.setProperty('--dx', Math.round(35 + Math.random() * 20) + 'vw');
    box.appendChild(img);
  }
  document.body.prepend(box);
  return () => box.remove();
}

/**
 * Ticker: a "live" bar. Fixed label with a pulsing dot on one side, chips (avatar + artist + title + age) scrolling beside it,
 * fresh songs first. Pauses on hover/tap and with the pause button; with reduced motion it becomes a manual scroller.
 */
const TK_KEY = 'np-ticker-paused';
const TICKER_MIN = 5;

/** Random order where weight 3 songs tend to come earlier than weight 1 songs (no song is repeated). */
function weightedShuffle(items, weightOf) {
  return items.map(x => ({ x: x, k: Math.pow(Math.random(), 1 / weightOf(x)) })).sort((p, q) => q.k - p.k).map(o => o.x);
}

function buildTicker(el, songs, albums, hotDate) {
  if (!songs.length) { el.classList.add('hidden'); return; }
  const today = localDate(new Date().toISOString());
  // all songs of the latest day; if that is fewer than 5, the most recent older songs fill it up to 5 so it always moves
  const pool = songs.filter(s => s.date === hotDate);
  songs.filter(s => s.date !== hotDate).slice(0, Math.max(0, TICKER_MIN - pool.length)).forEach(s => pool.push(s));
  const recentAlbums = albums.filter(a => pool.some(s => s.date === a.date));

  const avatar = s => s.thumb
    ? `<span class="tk-av" style="background-image:url('${esc(s.thumb)}')"></span>`
    : `<span class="tk-av">${esc(Array.from(((artistOf(s).name || s.title) + '').replace(/[^\p{L}\p{N}]/gu, ''))[0] || '♪')}</span>`;
  const fresh = s => (Date.now() - Date.parse(s.created)) < 3 * 3600 * 1000;

  const song = s => {
    const name = artistOf(s).name;
    return `<a class="tk-chip${s.date === today ? ' hot' : ''}${fresh(s) ? ' fresh' : ''}" href="#/day/${s.date}/${encodeURIComponent(s.id)}">
      ${avatar(s)}
      <span class="tk-txt"><b>${esc(s.title)}</b><small>${name ? esc(name) + ' · ' : ''}${fresh(s) ? '<em>עכשיו</em> ' : ''}${esc(ago(s.created))}</small></span>
    </a>`;
  };
  const album = a => `<a class="tk-chip hot album" href="${albumHref(a)}">
      <span class="tk-av">💿</span>
      <span class="tk-txt"><b>${albumLabel(a)}</b><small>${esc(a.artist)} · ${a.count} שירים</small></span></a>`;

  const label = pool.some(s => s.date === today) ? 'עלה היום' : 'עלה לאחרונה';
  const one = weightedShuffle(pool, s => (s.date === hotDate ? 3 : 1)).slice(0, 30);
  const html = recentAlbums.map(album).join('') + one.map(song).join('');

  el.innerHTML = `<div class="tk-label"><span class="live-dot"></span><span>${label}</span></div>
    <div class="tk-win"><div class="track"><div class="tk-set">${html}</div><div class="tk-set">${html}</div></div></div>
    <button class="tk-pause" aria-label="עצירה והמשך" title="עצירה / המשך">❚❚</button>`;

  const track = el.querySelector('.track');
  const win = el.querySelector('.tk-win');
  let paused = false;
  try { paused = localStorage.getItem(TK_KEY) === '1'; } catch (e) {}
  const apply = () => { el.classList.toggle('paused', paused); el.querySelector('.tk-pause').textContent = paused ? '▶' : '❚❚'; };
  apply();
  el.querySelector('.tk-pause').onclick = () => {
    paused = !paused; apply();
    try { localStorage.setItem(TK_KEY, paused ? '1' : '0'); } catch (e) {}
  };
  requestAnimationFrame(() => {
    // very wide screens: repeat the set until it is wider than the window, so the bar always moves
    const sets = track.querySelectorAll('.tk-set');
    const unit = sets[0].scrollWidth;
    const copies = Math.max(1, Math.ceil((win.clientWidth * 1.1) / Math.max(unit, 1)));
    for (let c = 1; c < copies; c++) sets.forEach(s => s.insertAdjacentHTML('beforeend', html));
    const half = sets[0].scrollWidth;
    track.style.animationDuration = Math.max(25, Math.round(half / 60)) + 's';
  });
}

async function viewHome(root, args, query, token) {
  _stopBubbles = startBubbles();
  root.innerHTML = `
    <div class="ticker" id="ticker" aria-label="עלו לאחרונה"></div>
    <div class="wrap">
      <section class="hero hero-slim">
        <span class="badge">חינמי לחלוטין</span>
        <h1>מתנגן כעת - השירים <span class="g">החדשים</span><br>במקום אחד</h1>
        <p>מתעדכן אוטומטית לאורך כל היום. האזינו, הורידו, או הצטרפו לרשימות התפוצה.</p>
      </section>
      <div id="albums"></div>
      <section class="section" id="featureBox">${skeletons(1)}</section>
      <section class="section hidden" id="hotBox">
        <div class="section-title"><h2 id="hotTitle">עוד מהיום</h2></div>
        <div class="scroller" id="hotRow"></div>
      </section>
      <section class="hero hero-stats">
        <div class="stats">
          <div class="stat"><b id="stSongs">0</b><span>שירים באתר</span></div>
          <div class="stat"><b id="stDays">0</b><span>ימי עדכונים</span></div>
          <div class="stat"><b id="stArtists">0</b><span>זמרים</span></div>
        </div>
        <p class="muted" id="lastUpdate">&nbsp;</p>
        <div class="btn-row">
          <a class="btn" href="#/join">✉ הצטרפות לעדכונים</a>
          <a class="btn alt" href="#/search">🔍 חיפוש שיר</a>
        </div>
      </section>
      <section class="section">
        <div class="section-title"><h2>קודם לכן</h2><a class="muted" href="#/archive">לכל הארכיון ←</a></div>
        <div id="recent" class="songs">${skeletons(4)}</div>
      </section>
    </div>`;

  const [recent, index, artists] = await Promise.all([getRecent(), getJson('index.json'), loadArtistNames()]);
  if (!alive(token)) return;

  countUp(qs('#stSongs'), index.totalSongs || 0);
  countUp(qs('#stDays'), index.totalDays || 0);
  countUp(qs('#stArtists'), artists.length);

  const songs = recent.slice().sort((a, b) => String(b.created).localeCompare(String(a.created)));
  if (!songs.length) { qs('#featureBox').innerHTML = ''; qs('#recent').innerHTML = '<div class="empty">אין עדיין שירים</div>'; return; }
  qs('#lastUpdate').textContent = 'שיר אחרון עלה ' + ago(songs[0].created);

  const today = localDate(new Date().toISOString());
  const hotDate = songs.some(s => s.date === today) ? today : songs[0].date;
  const albums = detectAlbums(songs).filter(a => a.fresh);   // home and ticker: only really new albums

  buildTicker(qs('#ticker'), songs, albums, hotDate);
  qs('#albums').innerHTML = albums.length ? `<section class="section">${albums.map(albumBanner).join('')}</section>` : '';

  // newest song as a big banner, the rest of the day as square cards
  const hot = songs.filter(s => s.date === hotDate);
  qs('#featureBox').innerHTML = songFeature(songs[0]);
  const rest = hot.filter(s => s.id !== songs[0].id);
  if (rest.length) {
    qs('#hotTitle').textContent = hotDate === today ? 'עוד מהיום' : 'עוד מ' + fmtDate(hotDate);
    qs('#hotRow').innerHTML = rest.map((s, i) => songTile(s, { index: i })).join('');
    qs('#hotBox').classList.remove('hidden');
  }

  // earlier days stay as compact rows, grouped by day
  let html = '', lastDate = '', i = 0;
  songs.filter(s => s.date !== hotDate).forEach(s => {
    if (s.date !== lastDate) {
      lastDate = s.date;
      html += `<div class="day-head"><h3><a href="#/day/${s.date}">${esc(fmtDate(s.date, true))}</a></h3>
               <span class="muted">${civil(s.date)}</span></div>`;
    }
    html += songCard(s, { index: i++ });
  });
  qs('#recent').innerHTML = html || '<div class="empty">אין שירים מהימים הקודמים</div>';
}

// ---------- Day ----------

async function viewDay(root, args, query, token) {
  const date = args[0];
  const focusId = args[1] ? decodeURIComponent(args[1]) : '';
  root.innerHTML = `<main class="wrap">
    <section class="hero" style="padding-bottom:6px">
      <h1 id="dayTitle"><span class="g">טוען...</span></h1>
      <p id="daySub">&nbsp;</p>
      <div class="btn-row" style="margin-top:14px">
        <a class="btn alt small hidden" id="prevDay">→ יום קודם</a>
        <a class="btn alt small" href="#/archive">לארכיון</a>
        <span id="dlAllBox"></span>
        <a class="btn alt small hidden" id="nextDay">יום הבא ←</a>
      </div>
    </section>
    <div id="songs" class="songs section">${skeletons(6)}</div></main>`;

  let day, index;
  try {
    [day, index] = await Promise.all([
      getJson('days/' + date + '.json').catch(err => { if (TEST_MODE) return { songs: [] }; throw err; }),   // a day that only has test songs
      getJson('index.json'), loadArtistNames()]);
  } catch (err) {
    if (!alive(token)) return;
    qs('#dayTitle').innerHTML = '<span class="g">היום לא נמצא</span>';
    throw err;
  }
  if (!alive(token)) return;

  document.title = shortHeb(date) + ' · NOW PLAYING';
  qs('#dayTitle').innerHTML = `<span class="g">${esc(fmtDate(date, true))}</span>`;
  qs('#daySub').textContent = civil(date) + ' · ' + (day.count || 0) + ' שירים';

  const tests = (await loadTests()).filter(t => t.date === date);
  const songs = (day.songs || []).map(s => Object.assign({ date: date }, s)).concat(tests).sort((a, b) => String(b.created).localeCompare(String(a.created)));
  setDownloadAll(songs, date, 'day');
  qs('#songs').innerHTML = songs.map((s, i) => songCard(s, { index: i })).join('') ||
    '<div class="empty">אין שירים ביום הזה</div>';
  const dayAlbums = detectAlbums(songs);
  if (dayAlbums.length) qs('#songs').insertAdjacentHTML('beforebegin', `<div class="section">${dayAlbums.map(albumBanner).join('')}</div>`);

  const days = (index.days || []).map(d => d.date);
  const pos = days.indexOf(date);
  if (pos >= 0 && pos + 1 < days.length) { const a = qs('#prevDay'); a.href = '#/day/' + days[pos + 1]; a.classList.remove('hidden'); }
  if (pos > 0) { const a = qs('#nextDay'); a.href = '#/day/' + days[pos - 1]; a.classList.remove('hidden'); }

  // arrived from the ticker or a search result: scroll to the song and highlight it
  if (focusId) {
    const target = document.getElementById('s-' + focusId);
    if (target) setTimeout(() => {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.add('flash');
    }, 300);
  }
}

// ---------- Archive ----------

async function viewArchive(root, args, query, token) {
  root.innerHTML = `<main class="wrap">
    <section class="hero" style="padding-bottom:6px">
      <h1><span class="g">ארכיון</span> העדכונים</h1><p id="sub">&nbsp;</p>
    </section>
    <div id="months" class="section">${skeletons(4)}</div></main>`;

  const index = await getJson('index.json');
  if (!alive(token)) return;
  const days = index.days || [];
  qs('#sub').textContent = (index.totalSongs || 0).toLocaleString('he-IL') + ' שירים ב-' + days.length + ' ימים';

  // group days by Hebrew month, newest first
  const months = [], byKey = {};
  days.forEach(d => {
    const h = heb(d.date);
    const key = h.month + ' ' + h.year;
    if (!byKey[key]) { byKey[key] = { key: key, days: [], count: 0 }; months.push(byKey[key]); }
    byKey[key].days.push(d);
    byKey[key].count += d.count || 0;
  });

  qs('#months').innerHTML = months.map((m, i) => `
    <details class="month" ${i === 0 ? 'open' : ''}>
      <summary><span>${esc(m.key)}</span><span class="muted">${m.count} שירים</span></summary>
      <div class="grid">${m.days.map(d => `
        <a class="tile" href="#/day/${d.date}">
          <b>${esc(fmtDate(d.date))}</b>
          <small>${civil(d.date)} · ${d.count} שירים</small>
        </a>`).join('')}</div>
    </details>`).join('') || '<div class="empty">אין עדיין ימים בארכיון</div>';
}

// ---------- Artists ----------

async function viewArtists(root, args, query, token) {
  root.innerHTML = `<main class="wrap">
    <section class="hero" style="padding-bottom:6px"><h1><span class="g">זמרים</span></h1><p id="sub">&nbsp;</p></section>
    <div class="search-box"><input class="input" id="filter" placeholder="חיפוש זמר..." autocomplete="off"></div>
    <div class="btn-row" style="justify-content:flex-start;margin-bottom:12px">
      <button class="btn small" data-sort="last">עדכון אחרון</button>
      <button class="btn small alt" data-sort="count">הכי הרבה שירים</button>
      <button class="btn small alt" data-sort="name">א-ב</button>
    </div>
    <div id="list" class="grid">${skeletons(6)}</div></main>`;

  qs('#filter').focus({ preventScroll: true });   // ready to type as soon as the tab opens
  const all = await getJson('artists.json');
  if (!alive(token)) return;
  let sortBy = 'last';
  qs('#sub').textContent = all.length + ' זמרים באתר';

  function draw() {
    const f = norm(qs('#filter').value);
    const list = all.filter(a => !f || norm(a.name).includes(f)).sort((a, b) =>
      sortBy === 'count' ? b.count - a.count :
      sortBy === 'name' ? a.name.localeCompare(b.name, 'he') :
      String(b.last).localeCompare(String(a.last)));
    qs('#list').innerHTML = list.map((a, i) => `
      <a class="tile" href="#/artist/${encodeURIComponent(a.id)}" style="animation-delay:${Math.min(i, 12) * 0.03}s">
        <b>${esc(a.name)} ${starArtist(a.id, a.name)}</b>
        <small>${a.count} שירים · אחרון: ${esc(a.last ? shortHeb(localDate(a.last)) : '-')}</small>
        ${a.lastTitle ? `<small style="display:block">${esc(a.lastTitle)}</small>` : ''}
      </a>`).join('') || '<div class="empty">לא נמצאו זמרים</div>';
  }
  draw();
  qs('#filter').addEventListener('input', draw);
  document.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => {
    sortBy = b.dataset.sort;
    document.querySelectorAll('[data-sort]').forEach(x => x.classList.toggle('alt', x !== b));
    draw();
  });
}

async function viewArtist(root, args, query, token) {
  const id = decodeURIComponent(args[0]);
  root.innerHTML = `<main class="wrap">
    <section class="hero" style="padding-bottom:6px">
      <h1 id="name"><span class="g">טוען...</span></h1><p id="sub">&nbsp;</p>
      <div class="btn-row" style="margin-top:14px"><a class="btn alt small" href="#/artists">→ לכל הזמרים</a><span id="dlAllBox"></span></div>
    </section>
    <div id="songs" class="songs section">${skeletons(5)}</div></main>`;

  const [artists, rows, recent0, tests] = await Promise.all([
    getJson('artists.json'), getJson('search.json'), getJson('recent.json').catch(() => ({ songs: [] })), loadTests()]);
  const recent = { songs: (recent0.songs || []).concat(tests) };
  if (!alive(token)) return;
  artists.forEach(a => _artistNames[a.id] = a.name);
  const artist = artists.find(a => a.id === id);
  if (!artist) {
    qs('#name').innerHTML = '<span class="g">הזמר לא נמצא</span>';
    qs('#songs').innerHTML = '<div class="empty"><a href="#/artists">לרשימת הזמרים</a></div>';
    return;
  }
  document.title = artist.name + ' · NOW PLAYING';
  qs('#name').innerHTML = `<span class="g">${esc(artist.name)}</span> ${starArtist(id, artist.name)}`;

  const map = new Map();
  rows.map(rowToSong).forEach(s => { if ((s.artists || []).includes(id)) map.set(s.id, s); });
  (recent.songs || []).forEach(s => { if ((s.artists || []).includes(id)) map.set(s.id, s); });
  const songs = [...map.values()].sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
  qs('#sub').textContent = songs.length + ' שירים';
  setDownloadAll(songs, 'artist/' + id, 'artist');
  const albums = detectAlbums(songs);
  qs('#songs').innerHTML = (albums.length ? albums.map(a => `<a class="album-banner" href="${albumHref(a)}">
      <span class="ab-icon">💿</span><span class="ab-text"><b>${a.kind === 'album' ? 'אלבום' : 'מיני אלבום'} · ${esc(fmtDate(a.date, true))}</b>
      <span>${a.count} שירים</span></span><span class="ab-go">לשירי האלבום ←</span></a>`).join('') : '') +
    (songs.map((s, i) => songCard(s, { index: i, showDate: true })).join('') || '<div class="empty">אין שירים</div>');
}

// ---------- Albums tab: every album and mini album, found by release day and artist ----------

async function viewAlbums(root, args, query, token) {
  root.innerHTML = `<main class="wrap">
    <section class="hero" style="padding-bottom:6px">
      <h1><span class="g">אלבומים</span></h1>
      <p>זמר שהוציא 5 שירים ומעלה באותו יום: 5–8 שירים הם מיני אלבום, 9 ומעלה אלבום.</p>
    </section>
    <div class="chips" id="albFilter">
      <button class="chip on" data-f="all">הכול</button><button class="chip" data-f="album">אלבומים</button><button class="chip" data-f="mini">מיני אלבומים</button>
    </div>
    <div id="albList" class="album-list section">${skeletons(3)}</div></main>`;
  const [rows, recent, tests] = await Promise.all([getJson('search.json'), getJson('recent.json').catch(() => ({ songs: [] })), loadTests(), loadArtistNames()]);
  if (!alive(token)) return;
  const map = new Map();
  rows.map(rowToSong).forEach(s => map.set(s.id, s));
  (recent.songs || []).concat(tests).forEach(s => map.set(s.id, s));
  const albums = detectAlbums([...map.values()]);

  function draw(f) {
    const list = albums.filter(a => f === 'all' || a.kind === f);
    qs('#albList').innerHTML = list.map(a => `
      <a class="album-card ${a.kind}" href="${albumHref(a)}">
        <span class="ac-kind">${a.kind === 'album' ? 'אלבום' : 'מיני אלבום'}</span>
        <b>${esc(a.artist)}</b>
        <span class="ac-meta">${a.count} שירים · ${esc(fmtDate(a.date, true))}</span>
      </a>`).join('') || '<div class="empty">לא נמצאו אלבומים</div>';
  }
  draw('all');
  qs('#albFilter').onclick = e => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    qs('#albFilter').querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === b));
    draw(b.dataset.f);
  };
}

// ---------- Album ----------

async function viewAlbum(root, args, query, token) {
  const date = args[0];
  const key = decodeURIComponent(args[1]);
  root.innerHTML = `<main class="wrap">
    <section class="hero" style="padding-bottom:6px">
      <span class="badge" id="albKind">💿 אלבום</span>
      <h1 id="albTitle"><span class="g">טוען...</span></h1><p id="albSub">&nbsp;</p>
      <div class="btn-row" style="margin-top:14px"><a class="btn alt small" href="#/day/${esc(date)}">ליום המלא</a><span id="dlAllBox"></span></div>
    </section>
    <div id="songs" class="songs section">${skeletons(5)}</div></main>`;

  const [songs] = await Promise.all([getDaySongs(date), loadArtistNames()]);
  if (!alive(token)) return;
  const mine = songs.filter(s => albumKey(s) === key).sort((a, b) => String(a.created).localeCompare(String(b.created)));
  const album = detectAlbums(mine)[0];
  const first = mine[0];
  const name = (first && (artistOf(first).name)) || '';
  qs('#albKind').textContent = '💿 ' + (album ? albumLabel(album) : 'אלבום');
  qs('#albTitle').innerHTML = `<span class="g">${esc(name)}</span> ${key.indexOf('n-') !== 0 ? starArtist(key, name) : ''}`;
  qs('#albSub').textContent = fmtDate(date, true) + ' · ' + mine.length + ' שירים';
  setDownloadAll(mine, 'album/' + date + '/' + key, 'album');
  document.title = name + ' · NOW PLAYING';
  qs('#songs').innerHTML = mine.map((s, i) => songCard(s, { index: i })).join('') || '<div class="empty">לא נמצאו שירים</div>';
}

/** All songs of one release day (day file). */
async function getDaySongs(date) {
  const day = await getJson('days/' + date + '.json').catch(err => { if (TEST_MODE) return { songs: [] }; throw err; });
  const tests = (await loadTests()).filter(t => t.date === date);
  return (day.songs || []).map(s => Object.assign({ date: date }, s)).concat(tests);
}

// ---------- Favorites ----------

/** Called after any star change; the favorites page redraws itself. */
function onFavsChanged() {
  if (parseHash().path === 'favorites') route();
}

async function viewFavorites(root, args, query, token) {
  const f = favs();
  const artistIds = Object.keys(f.artists);
  const songs = Object.values(f.songs).sort((a, b) => (b.added || 0) - (a.added || 0));
  await loadArtistNames();
  if (!alive(token)) return;

  root.innerHTML = `<main class="wrap">
    <section class="hero" style="padding-bottom:6px">
      <h1><span class="g">★ מועדפים</span></h1>
      <p>הזמרים והשירים שסימנתם בכוכב. נשמר בדפדפן הזה בלבד, ובכל כניסה לאתר נודיע אם זמר מועדף הוציא שיר חדש.</p>
    </section>
    <section class="section">
      <div class="section-title"><h2>זמרים מועדפים</h2></div>
      <div class="grid">${artistIds.map(id => `
        <a class="tile" href="#/artist/${encodeURIComponent(id)}">
          <b>${esc(_artistNames[id] || f.artists[id].name || id)} ${starArtist(id, _artistNames[id] || f.artists[id].name)}</b>
          <small>לדף הזמר</small></a>`).join('') ||
        '<div class="empty" style="grid-column:1/-1">עוד לא סימנתם זמרים. לחצו על ★ ליד שם זמר.</div>'}</div>
    </section>
    <section class="section">
      <div class="section-title"><h2>שירים מועדפים</h2></div>
      <div class="songs">${songs.map((s, i) => songCard(s, { index: i, showDate: true })).join('') ||
        '<div class="empty">עוד לא סימנתם שירים. לחצו על ★ בכרטיס של שיר.</div>'}</div>
    </section></main>`;
}

// ---------- New song from a favorite artist: popup on entry ----------

async function checkFavNotifications() {
  const f = favs();
  const ids = Object.keys(f.artists);
  if (!ids.length) return;
  let songs;
  try { songs = await getRecent(); } catch (e) { return; }
  const fresh = songs.filter(s =>
    (s.artists || []).some(a => f.artists[a] && Date.parse(s.created) > Date.parse(f.artists[a].since)) &&
    f.notified.indexOf(s.id) === -1)
    .sort((a, b) => String(b.created).localeCompare(String(a.created)));
  if (!fresh.length) return;

  fresh.forEach(s => f.notified.push(s.id));
  f.notified = f.notified.slice(-300);
  saveFavs();
  await loadArtistNames();

  const box = document.createElement('div');
  box.className = 'fav-toast';
  box.innerHTML = `<button class="ft-x" aria-label="סגירה">✕</button>
    <div class="ft-head">⭐ ${fresh.length === 1 ? 'זמר מועדף הוציא שיר חדש' : 'יש שירים חדשים מזמרים מועדפים'}</div>
    ${fresh.slice(0, 3).map(s => `<a class="ft-item" href="#/day/${s.date}/${encodeURIComponent(s.id)}">
      <b>${esc(artistOf(s).name)}</b><span>${esc(s.title)}</span><i>לשיר ←</i></a>`).join('')}
    ${fresh.length > 3 ? `<div class="muted" style="padding:4px 2px">ועוד ${fresh.length - 3}...</div>` : ''}`;
  document.body.appendChild(box);
  const close = () => box.classList.add('out');
  box.querySelector('.ft-x').onclick = close;
  box.addEventListener('click', e => { if (e.target.closest('.ft-item')) close(); });
  setTimeout(() => { box.classList.add('out'); setTimeout(() => box.remove(), 500); }, 15000);
}

// ---------- Search ----------

async function viewSearch(root, args, query, token) {
  root.innerHTML = `<main class="wrap">
    <section class="hero" style="padding-bottom:0">
      <h1><span class="g">חיפוש</span> שיר</h1><p>חפשו לפי שם שיר או זמר, בעברית או באנגלית</p>
    </section>
    <div class="search-box"><input class="input" id="q" placeholder="למשל: שוואקי, אברהם פריד, חנוכה..." autocomplete="off"></div>
    <p class="muted" id="count">טוען אינדקס...</p>
    <div id="results" class="songs"></div>
    <div class="btn-row section"><button class="btn alt hidden" id="more">עוד תוצאות</button></div></main>`;

  qs('#q').focus({ preventScroll: true });   // ready to type as soon as the tab opens
  const [data0, tests] = await Promise.all([getJson('search.json'), loadTests(), loadArtistNames()]);
  if (!alive(token)) return;
  // a test song travels in the row as its 8th element
  const data = data0.concat(tests.map(t => [t.id, t.artist || '', t.title, t.date, t.time || '', t.artists || [], 0, t]));
  const PAGE = 30;
  const rows = data.slice().sort((a, b) => (b[3] + b[4]).localeCompare(a[3] + a[4]));
  rows.forEach(r => r._t = norm(r[1] + ' ' + r[2] + ' ' + (r[5] || []).map(id => _artistNames[id] || '').join(' ')));
  let hits = [], shown = 0;

  function render(reset) {
    if (reset) { shown = 0; qs('#results').innerHTML = ''; }
    const part = hits.slice(shown, shown + PAGE);
    qs('#results').insertAdjacentHTML('beforeend', part.map((s, i) => songCard(s, { index: i, showDate: true })).join(''));
    shown += part.length;
    qs('#more').classList.toggle('hidden', shown >= hits.length);
    markPlaying();
  }
  function run() {
    const q = qs('#q').value;
    const words = norm(q).split(' ').filter(Boolean);
    // keep the query in the address without triggering a route change
    try { history.replaceState(null, '', q ? '#/search?q=' + encodeURIComponent(q) : '#/search'); } catch (e) {}
    if (!words.length) { hits = []; qs('#count').innerHTML = '&nbsp;'; render(true); return; }
    hits = rows.filter(r => words.every(w => r._t.includes(w))).map(rowToSong);
    qs('#count').textContent = hits.length ? hits.length + ' תוצאות' : 'לא נמצאו תוצאות';
    render(true);
  }
  let timer;
  qs('#q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 150); });
  qs('#more').onclick = () => render(false);
  qs('#count').innerHTML = '&nbsp;';
  if (query.get('q')) qs('#q').value = query.get('q');
  run();
  qs('#q').focus();
}

// ---------- Join ----------

function viewJoin(root) {
  const target = isMobile() ? '_top' : '_blank';
  root.innerHTML = `<main class="wrap">
    <section class="hero" style="padding-bottom:6px">
      <span class="badge">חינמי לחלוטין</span>
      <h1>הצטרפות <span class="g">לעדכונים</span></h1>
      <p>בחרו באיזו תדירות לקבל את השירים החדשים למייל</p>
    </section>
    <div class="steps-box">
      <h2>✨ איך מצטרפים? 3 צעדים פשוטים</h2>
      <ol class="steps">
        <li><span>לוחצים על <b>הצטרפות</b> ברשימה הרצויה, ו<b>שולחים</b> את ההודעה שנפתחת (אפשר ריקה).</span></li>
        <li><span>תגיע אליכם <b>הודעת אימות</b> מ-Google Groups. לא הגיעה? <b>בדקו בספאם</b>.</span></li>
        <li><span><b>משיבים (Reply)</b> להודעת האימות, וזהו! אתם רשומים 🎉</span></li>
      </ol>
    </div>
    <div class="note red"><b>חשוב:</b> בגלל שינויים ב-Gmail, קבצי דרייב לא מוצגים כקבצים מצורפים.
      מי שיש לו מייל בלבד, או שדרייב חסום אצלו, צריך לבחור את מסלולי <b>"עם קבצים מצורפים"</b>
      (ייתכן פיצול להודעות נפרדות מעל 8MB).</div>
    <div id="lists" class="grid section">${NP.LISTS.map(l => `
      <div class="tile">
        <b>${esc(l.label)}</b>
        <small class="addr">${esc(l.id)}@googlegroups.com</small>
        <div style="margin-top:10px">
          <a class="btn green small" target="${target}" rel="noopener" data-list="${esc(l.id)}"
             href="${groupMailLink([l.id], 'subscribe', 'subscribe', 'הצטרפות')}">✓ הצטרפות</a>
        </div>
      </div>`).join('')}</div>
    <div class="card-box" style="text-align:center">
      <b>הסרה מהרשימות</b>
      <p class="muted" style="margin:6px 0 12px">שולחים את ההודעה שנפתחת, ומאשרים את הודעת ההסרה שתחזור</p>
      <div class="btn-row">${NP.LISTS.map(l => `
        <a class="btn alt small" target="${target}" rel="noopener"
           href="${groupMailLink([l.id], 'unsubscribe', 'unsubscribe', 'הסרה')}">${esc(l.label)}</a>`).join('')}
        <a class="btn red small" target="${target}" rel="noopener"
           href="${groupMailLink(NP.LISTS.map(l => l.id), 'unsubscribe', 'unsubscribe', 'הסרה מכל הרשימות')}">✕ הסרה מכל הרשימות</a>
      </div>
    </div></main>`;

  qs('#lists').addEventListener('click', e => {
    const a = e.target.closest('[data-list]');
    if (a) track('join/' + a.dataset.list, 'הצטרפות: ' + a.dataset.list);
  });
}

// ---------- Contact ----------

function viewContact(root) {
  root.innerHTML = `<main class="wrap" style="max-width:640px">
    <section class="hero" style="padding-bottom:6px"><h1><span class="g">צור קשר</span></h1>
      <p>הצעות, בקשות לזמרים, או דיווח על תקלה</p></section>
    <div class="card-box" style="text-align:center">
      <b>הקו הטלפוני</b>
      <div style="font-size:26px;font-weight:800;margin:6px 0">${esc(NP.PHONE)}</div>
      <a class="btn" href="tel:${NP.PHONE.replace(/-/g, '')}">📞 חיוג</a>
      <p class="muted" style="margin:10px 0 0">בקרוב: צינתוקים על עדכונים חדשים</p>
    </div>
    <form class="card-box" id="form" novalidate>
      <label>מייל לחזרה
        <input class="input" type="email" name="email" required maxlength="120" autocomplete="email" dir="ltr"></label>
      <label style="display:block;margin-top:12px">נושא
        <input class="input" name="subject" required maxlength="120"></label>
      <label style="display:block;margin-top:12px">הודעה
        <textarea class="input" name="message" rows="6" required maxlength="3000"></textarea></label>
      <div class="hp" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div>
      <div id="msg"></div>
      <button class="btn" type="submit" id="send" style="margin-top:14px;width:100%">שליחה</button>
    </form></main>`;

  const openedAt = Date.now();
  const ERRORS = {
    invalid_email: 'כתובת המייל לא תקינה', missing_fields: 'נא למלא את כל השדות', too_long: 'ההודעה ארוכה מדי',
    too_fast: 'נא להמתין כמה שניות ולנסות שוב', rate_limited: 'נשלחו יותר מדי הודעות. נסו שוב מאוחר יותר',
    quota: 'השירות עמוס כרגע. נסו שוב מחר'
  };
  const say = (text, ok) => { qs('#msg').innerHTML = `<div class="note ${ok ? 'green' : 'red'}">${esc(text)}</div>`; };

  qs('#form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    const data = {
      action: 'contact', email: f.email.value.trim(), subject: f.subject.value.trim(),
      message: f.message.value.trim(), website: f.website.value, elapsed: Date.now() - openedAt
    };
    if (!data.email || !data.subject || !data.message) return say(ERRORS.missing_fields);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return say(ERRORS.invalid_email);
    const btn = qs('#send');
    btn.disabled = true; btn.textContent = 'שולח...';
    try {
      const res = await fetch(NP.CONTACT_URL, {
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(data)
      });
      const out = await res.json();
      if (out.ok) { say('ההודעה נשלחה, תודה! נחזור אליכם בהקדם.', true); f.reset(); track('contact/sent', 'צור קשר: נשלח'); }
      else say(ERRORS[out.error] || 'השליחה נכשלה. נסו שוב.');
    } catch (err) {
      console.error(err);
      say('אין חיבור לשרת כרגע. נסו שוב בעוד רגע.');
    } finally {
      btn.disabled = false; btn.textContent = 'שליחה';
    }
  });
}

// ---------- Start ----------

renderShell();
route();
checkFavNotifications();
