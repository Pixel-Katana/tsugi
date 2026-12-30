const API = 'https://graphql.anilist.co';
const view = document.getElementById('view');
const MIN = 60_000;

// ---------- small helpers ----------
// Builds elements with text nodes only, so API text can never become markup.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'line') el.style.setProperty('--line', v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}
const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
let toastTimer;
function toast(text) {
  const t = document.getElementById('toast');
  t.textContent = text; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}

// ---------- saved data ----------
let settings = { title: 'english', ...load('tsugi:settings', {}) };
let list = load('tsugi:list', {});
function save() {
  const put = () => {
    localStorage.setItem('tsugi:list', JSON.stringify(list));
    localStorage.setItem('tsugi:settings', JSON.stringify(settings));
  };
  try { put(); } catch {
    clearCache();
    try { put(); } catch { toast("Couldn't save: this browser's storage is full or turned off."); }
  }
}
addEventListener('storage', e => { // another tab changed the list
  if (e.key === 'tsugi:list') { list = load('tsugi:list', {}); if (route().name === 'list') render(); }
});

// ---------- AniList ----------
const CP = 'tsugi:cache:';
const cacheKeys = () => Object.keys(localStorage).filter(k => k.startsWith(CP));
function clearCache() { try { cacheKeys().forEach(k => localStorage.removeItem(k)); } catch {} }

async function api(query, variables, ttl = 10 * MIN) {
  const key = CP + JSON.stringify([query.length, query.slice(0, 40), variables]);
  const hit = load(key, null);
  if (hit && Date.now() - hit.at < ttl) return hit.data;
  try {
    const res = await fetch(API, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }) });
    if (res.status === 429) throw new Error('AniList is getting too many requests. Wait a minute, then try again.');
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.data) throw new Error(res.status === 404 ? "AniList doesn't have this show." : `AniList returned an error (${res.status}). Try again shortly.`);
    try {
      if (cacheKeys().length > 60) clearCache();
      localStorage.setItem(key, JSON.stringify({ at: Date.now(), data: body.data }));
    } catch { clearCache(); }
    return body.data;
  } catch (err) {
    if (hit) { toast('Showing saved data; AniList is unreachable.'); return hit.data; }
    throw err instanceof TypeError ? new Error("Couldn't reach AniList. Check your connection, then try again.") : err;
  }
}

const CARD = `id title{romaji english} coverImage{large color} format status episodes averageScore seasonYear isAdult
  nextAiringEpisode{episode airingAt}`;
const Q_DAY = `query day($from:Int,$to:Int,$page:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage}
  airingSchedules(airingAt_greater:$from,airingAt_lesser:$to,sort:TIME){episode airingAt media{${CARD} externalLinks{site url type}}}}}`;
const Q_BROWSE = `query browse($page:Int,$search:String,$genre:String,$year:Int,$format:MediaFormat,$sort:[MediaSort]){Page(page:$page,perPage:30){pageInfo{hasNextPage}
  media(type:ANIME,isAdult:false,search:$search,genre:$genre,seasonYear:$year,format:$format,sort:$sort){${CARD}}}}`;
const Q_ONE = `query one($id:Int){Media(id:$id,type:ANIME){${CARD} description(asHtml:false) genres duration season siteUrl
  studios(isMain:true){nodes{name}} externalLinks{site url type language} trailer{id site}}}`;
const Q_IDS = `query ids($ids:[Int],$page:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage} media(id_in:$ids,type:ANIME){${CARD}}}}`;

// ---------- formatting ----------
const title = m => (settings.title === 'english' ? m.title.english || m.title.romaji : m.title.romaji || m.title.english) || 'Untitled';
const FORMATS = { TV: 'TV', TV_SHORT: 'TV short', MOVIE: 'Movie', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Special', MUSIC: 'Music' };
const STATUS = { RELEASING: 'Airing', FINISHED: 'Finished', NOT_YET_RELEASED: 'Not yet aired', CANCELLED: 'Cancelled', HIATUS: 'On hiatus' };
const clock = at => new Date(at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayTime = at => new Date(at * 1000).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
function until(at) {
  const m = Math.ceil((at * 1000 - Date.now()) / MIN);
  if (m <= 0) return 'Aired';
  const d = Math.floor(m / 1440), hr = Math.floor(m % 1440 / 60);
  return 'in ' + (d ? `${d}d ${hr}h` : hr ? `${hr}h ${m % 60}m` : `${m} min`);
}
const countdown = at => h('span', { 'data-at': at, class: 'num' }, until(at));
setInterval(() => document.querySelectorAll('[data-at]').forEach(el => { el.textContent = until(+el.dataset.at); }), 20_000);

function httpUrl(u) { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } }
const streams = m => (m.externalLinks || []).filter(l => l.type === 'STREAMING' && httpUrl(l.url));
function plain(html) {
  const doc = new DOMParser().parseFromString((html || '').replace(/\r?\n/g, ' ').replace(/<br\s*\/?>/gi, '\n'), 'text/html');
  return doc.body.textContent.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function cover(m, cls = 'cover') {
  const src = m.coverImage?.large, line = m.coverImage?.color;
  const blank = () => h('div', { class: `noimg ${cls === 'cover' ? '' : cls}`, line });
  if (!src) return blank();
  const img = h('img', { class: `cover ${cls}`, src, alt: '', loading: 'lazy', line });
  img.addEventListener('error', () => img.replaceWith(blank()));
  return img;
}

// ---------- watchlist ----------
const snap = ({ id, title, coverImage, format, status, episodes, averageScore, seasonYear, nextAiringEpisode }) =>
  ({ id, title, coverImage, format, status, episodes, averageScore, seasonYear, nextAiringEpisode });
const LISTS = { watching: 'Watching', planning: 'Plan to watch', completed: 'Completed' };
function setEntry(m, patch) {
  list[m.id] = { status: 'planning', progress: 0, score: 0, ...list[m.id], ...patch, media: snap(m), updated: Date.now() };
  save();
}
function airedCount(m) {
  if (m.nextAiringEpisode) return m.nextAiringEpisode.episode - (m.nextAiringEpisode.airingAt * 1000 > Date.now() ? 1 : 0);
  return m.status === 'FINISHED' ? m.episodes : null;
}
function setProgress(m, n) {
  const max = m.episodes || Infinity;
  const progress = Math.max(0, Math.min(max, Math.floor(n) || 0));
  const patch = { progress };
  const before = list[m.id]?.status;
  if (progress === max) { patch.status = 'completed'; if (before !== 'completed') toast('Finished. Moved to Completed.'); }
  else if (progress > 0 || before === 'completed') patch.status = 'watching';
  setEntry(m, patch);
}
function stepper(m, done) {
  const p = list[m.id]?.progress || 0;
  const go = n => () => { setProgress(m, n); done(n > p ? 'up' : 'down'); };
  return h('div', { class: 'step', role: 'group', 'aria-label': `Episodes watched of ${title(m)}` },
    h('button', { class: 'btn', 'data-step': 'down', 'aria-label': 'One episode fewer', disabled: p === 0, onclick: go(p - 1) }, '−'),
    h('output', { class: 'num' }, `${p} / ${m.episodes || '?'}`),
    h('button', { class: 'btn', 'data-step': 'up', 'aria-label': 'Watched one more episode', disabled: p === m.episodes, onclick: go(p + 1) }, '+'));
}

// ---------- views ----------
let run = 0; // increases on every render, so late responses for an old view are dropped
const loading = text => h('p', { class: 'msg soft', role: 'status' }, text);
const failure = (err, retry) => h('div', { class: 'msg', role: 'alert' }, h('p', {}, err.message), h('button', { class: 'btn', onclick: retry }, 'Try again'));

let dayOffset = 0, mineOnly = false;
async function scheduleView(id) {
  const now = new Date();
  const dayAt = n => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
  const days = h('div', { class: 'days', role: 'group', 'aria-label': 'Day' }, [...Array(7).keys()].map(n =>
    h('button', { 'aria-pressed': String(n === dayOffset), onclick: () => { dayOffset = n; render(); } },
      n ? dayAt(n).toLocaleDateString([], { weekday: 'short' }) : 'Today',
      h('small', {}, dayAt(n).toLocaleDateString([], { month: 'numeric', day: 'numeric' })))));
  const body = h('div', {}, loading('Loading the schedule…'));
  const mine = h('button', { class: 'btn', 'aria-pressed': String(mineOnly), onclick: () => { mineOnly = !mineOnly; render(); } }, 'My shows only');
  view.replaceChildren(h('div', { class: 'row between' },
    h('div', {}, h('h1', {}, 'Airing schedule'), h('p', { class: 'soft' }, `Times shown in ${Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_', ' ')}`)), mine), days, body);

  const from = dayAt(dayOffset) / 1000 - 1, to = dayAt(dayOffset + 1) / 1000;
  let all = [];
  for (let page = 1; page <= 5; page++) {
    const { Page } = await api(Q_DAY, { from, to, page });
    all.push(...Page.airingSchedules);
    if (!Page.pageInfo.hasNextPage) break;
  }
  if (id !== run) return;
  all = all.filter(a => a.media && !a.media.isAdult && (!mineOnly || list[a.media.id]));
  if (!all.length) {
    body.replaceChildren(h('div', { class: 'msg' }, h('p', {}, mineOnly ? 'Nothing on your watchlist airs this day.' : 'No episodes are listed for this day.'),
      mineOnly && h('a', { class: 'btn', href: '#/browse' }, 'Find shows to add')));
    return;
  }
  const stop = a => {
    const m = a.media, where = [...new Set(streams(m).map(s => s.site))].slice(0, 2).join(', ');
    const add = h('button', { class: 'btn', onclick: () => {
      if (list[m.id]) location.hash = `#/anime/${m.id}`;
      else { setEntry(m, { status: 'watching' }); paint(); toast('Added to Watching.'); }
    } });
    const paint = () => { add.textContent = list[m.id] ? 'Saved' : 'Add'; add.setAttribute('aria-label', `${list[m.id] ? 'Open saved show' : 'Add to watchlist'}: ${title(m)}`); };
    paint();
    return h('li', { class: 'stop', line: m.coverImage?.color },
      h('time', { class: 'num', datetime: new Date(a.airingAt * 1000).toISOString() }, clock(a.airingAt)), h('span', { class: 'dot' }), cover(m),
      h('div', { class: 'info' }, h('a', { href: `#/anime/${m.id}` }, title(m)),
        h('p', {}, `Episode ${a.episode}, `, countdown(a.airingAt), where && ` on ${where}`)), add);
  };
  const upcoming = all.filter(a => a.airingAt * 1000 > Date.now()), aired = all.filter(a => a.airingAt * 1000 <= Date.now());
  const next = dayOffset === 0 && upcoming[0];
  body.replaceChildren(h('div', { class: 'airings' },
    next && h('a', { class: 'sign', href: `#/anime/${next.media.id}`, line: next.media.coverImage?.color },
      h('div', { class: 'top' }, cover(next.media),
        h('div', { class: 'grow' }, h('p', { class: 'soft' }, 'Next to air'), h('h2', {}, title(next.media)), h('p', {}, `Episode ${next.episode}`)),
        h('div', { class: 'when' }, countdown(next.airingAt), h('small', {}, clock(next.airingAt)))),
      h('div', { class: 'band' })),
    aired.length > 0 && h('details', { open: !upcoming.length }, h('summary', {}, `Already aired today (${aired.length})`), h('ol', { class: 'route' }, aired.map(stop))),
    upcoming.length > 0 && h('ol', { class: 'route' }, upcoming.map(stop))));
}

const GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Mahou Shoujo', 'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'];
const SORTS = { TRENDING_DESC: 'Trending', POPULARITY_DESC: 'Most popular', SCORE_DESC: 'Top rated', START_DATE_DESC: 'Newest' };
const browse = { search: '', genre: '', year: '', format: '', sort: 'TRENDING_DESC', items: [], page: 0, more: true };
let browseReq = 0, typing;
const card = m => h('a', { class: 'card', href: `#/anime/${m.id}` }, cover(m), h('strong', {}, title(m)),
  h('span', {}, [FORMATS[m.format], m.seasonYear, m.averageScore && `${m.averageScore}%`].filter(Boolean).join(', ')));
function browseView() {
  const grid = h('div', { class: 'grid' }, browse.items.map(card));
  const foot = h('div', {});
  async function more() {
    const req = ++browseReq, page = browse.page + 1;
    foot.replaceChildren(loading('Loading shows…'));
    try {
      const search = browse.search.trim() || undefined;
      const { Page } = await api(Q_BROWSE, { page, search, genre: browse.genre || undefined, year: +browse.year || undefined,
        format: browse.format || undefined, sort: search && browse.sort === 'TRENDING_DESC' ? ['SEARCH_MATCH'] : [browse.sort] });
      if (req !== browseReq) return;
      const seen = new Set(browse.items.map(m => m.id));
      const fresh = Page.media.filter(m => !seen.has(m.id));
      browse.items.push(...fresh); browse.page = page; browse.more = Page.pageInfo.hasNextPage;
      grid.append(...fresh.map(card)); footer();
    } catch (err) { if (req === browseReq) foot.replaceChildren(failure(err, more)); }
  }
  function footer() {
    foot.replaceChildren(...(!browse.items.length ? [h('p', { class: 'msg' }, 'No shows match. Try fewer filters or a different spelling.')]
      : browse.more ? [h('button', { class: 'btn', onclick: more }, 'Show more')] : []));
  }
  function reset() { browse.items = []; browse.page = 0; browse.more = true; grid.replaceChildren(); more(); }
  const pick = (key, label, options) => {
    const s = h('select', { onchange: e => { browse[key] = e.target.value; reset(); } }, options.map(([v, t]) => h('option', { value: v }, t)));
    s.value = browse[key];
    return h('label', { class: 'field' }, label, s);
  };
  const search = h('input', { type: 'search', placeholder: 'Title', autocomplete: 'off', enterkeyhint: 'search',
    oninput: e => { browse.search = e.target.value; clearTimeout(typing); typing = setTimeout(reset, 450); } });
  search.value = browse.search;
  const thisYear = new Date().getFullYear();
  view.replaceChildren(h('h1', {}, 'Browse anime'), h('div', { class: 'filters', role: 'search' },
    h('label', { class: 'field' }, 'Search', search),
    pick('sort', 'Sort by', Object.entries(SORTS)),
    pick('genre', 'Genre', [['', 'Any genre'], ...GENRES.map(g => [g, g])]),
    pick('year', 'Year', [['', 'Any year'], ...Array.from({ length: thisYear + 2 - 1960 }, (_, i) => [String(thisYear + 1 - i), String(thisYear + 1 - i)])]),
    pick('format', 'Format', [['', 'Any format'], ...Object.entries(FORMATS)])), grid, foot);
  if (browse.page) footer(); else more();
}

let tab = 'watching';
async function listView(id) {
  const rows = h('div', {});
  const tabs = h('div', { class: 'row', role: 'group', 'aria-label': 'List' });
  function draw() {
    const entries = Object.values(list);
    tabs.replaceChildren(...Object.entries(LISTS).map(([k, label]) => h('button', { class: 'btn', 'aria-pressed': String(k === tab), onclick: () => { tab = k; draw(); } },
      `${label} (${entries.filter(e => e.status === k).length})`)));
    const shown = entries.filter(e => e.status === tab).sort((a, b) => title(a.media).localeCompare(title(b.media)));
    if (!shown.length) {
      rows.replaceChildren(h('div', { class: 'msg' }, h('p', {}, entries.length ? 'Nothing here yet.' : 'Your watchlist is empty. Add shows from Browse or the schedule to track your episodes.'),
        h('a', { class: 'btn main', href: '#/browse' }, 'Browse anime')));
      return;
    }
    rows.replaceChildren(...shown.map(e => {
      const m = e.media, aired = airedCount(m), behind = aired == null ? 0 : aired - e.progress;
      const total = m.episodes || aired;
      const next = m.nextAiringEpisode;
      return h('div', { class: 'item', 'data-id': m.id, line: m.coverImage?.color }, cover(m),
        h('div', {}, h('a', { class: 't', href: `#/anime/${m.id}` }, title(m)),
          tab === 'watching' && behind > 0 && h('p', { class: 'behind' }, `${behind} ${behind === 1 ? 'episode' : 'episodes'} to watch`),
          next && next.airingAt * 1000 > Date.now() ? h('p', {}, `Episode ${next.episode} airs `, countdown(next.airingAt)) : h('p', {}, STATUS[m.status] || ''),
          e.score > 0 && h('p', {}, `Your score: ${e.score}/10`),
          total > 0 && h('div', { class: 'track' }, bar(e.progress / total))),
        stepper(m, dir => { draw(); rows.querySelector(`[data-id="${m.id}"] [data-step=${dir}]`)?.focus(); }));
    }));
  }
  function bar(f) { const i = h('i'); i.style.width = `${Math.min(100, f * 100)}%`; return i; }
  view.replaceChildren(h('h1', {}, 'Watchlist'), tabs, rows);
  draw();

  // Refresh airing info in the background; the saved copy is already on screen.
  const ids = Object.keys(list).map(Number).sort((a, b) => a - b);
  let changed = false;
  try {
    for (let i = 0; i < ids.length; i += 50) {
      const { Page } = await api(Q_IDS, { ids: ids.slice(i, i + 50), page: 1 }, 30 * MIN);
      for (const m of Page.media) if (list[m.id]) { list[m.id].media = snap(m); changed = true; }
    }
  } catch { /* saved copy stays */ }
  if (changed) { save(); if (id === run && !rows.contains(document.activeElement)) draw(); }
}

async function detailView(id, animeId) {
  view.replaceChildren(loading('Loading show…'));
  const { Media: m } = await api(Q_ONE, { id: animeId });
  if (id !== run) return;
  document.title = `${title(m)} | Tsugi`;
  const track = h('section', { class: 'panel', 'aria-label': 'Your progress' });
  function draw(focus) {
    const e = list[m.id];
    if (!e) {
      track.replaceChildren(h('div', { class: 'row' },
        h('button', { class: 'btn main', onclick: () => { setEntry(m, { status: 'watching' }); draw(); toast('Added to Watching.'); } }, 'Start watching'),
        h('button', { class: 'btn', onclick: () => { setEntry(m, { status: 'planning' }); draw(); toast('Added to Plan to watch.'); } }, 'Plan to watch')));
      return;
    }
    const status = h('select', { onchange: ev => {
      const s = ev.target.value;
      setEntry(m, { status: s, ...(s === 'completed' && m.episodes ? { progress: m.episodes } : {}) }); draw();
    } }, Object.entries(LISTS).map(([v, t]) => h('option', { value: v }, t)));
    status.value = e.status;
    const score = h('select', { onchange: ev => { setEntry(m, { score: +ev.target.value }); } },
      h('option', { value: 0 }, 'Not rated'), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(n => h('option', { value: n }, `${n}/10`)));
    score.value = String(e.score || 0);
    track.replaceChildren(h('div', { class: 'row' }, h('label', { class: 'field' }, 'List', status), h('label', { class: 'field' }, 'Your score', score),
      h('div', { class: 'field' }, 'Episodes watched', stepper(m, draw))),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => {
        const old = list[m.id]; delete list[m.id]; save(); draw(); toast('Removed from your watchlist.');
        track.append(h('button', { class: 'btn', onclick: () => { list[m.id] = old; save(); draw(); } }, 'Undo remove'));
      } }, 'Remove from watchlist')));
    if (typeof focus === 'string') track.querySelector(`[data-step=${focus}]`)?.focus();
  }
  draw();
  const links = streams(m), next = m.nextAiringEpisode;
  const fact = (k, v) => v ? h('div', {}, h('dt', {}, k), h('dd', {}, String(v))) : null;
  const season = m.season && `${m.season[0]}${m.season.slice(1).toLowerCase()} ${m.seasonYear || ''}`;
  const alt = [m.title.english, m.title.romaji].find(t => t && t !== title(m));
  view.replaceChildren(
    h('div', {}, h('button', { class: 'btn', onclick: () => { if (visited > 1) history.back(); else location.hash = '#/schedule'; } }, 'Back')),
    h('article', { class: 'detail', line: m.coverImage?.color }, cover(m, 'poster'), h('div', {},
      h('div', {}, h('h1', {}, title(m)), alt && h('p', { class: 'soft' }, alt)),
      next && h('p', {}, h('strong', {}, `Episode ${next.episode} airs `, countdown(next.airingAt)), h('span', { class: 'soft' }, `, ${dayTime(next.airingAt)}`)),
      track,
      h('section', { class: 'panel' }, h('h2', {}, 'Where to watch'),
        links.length ? h('div', { class: 'row' }, links.map(l => h('a', { class: 'btn', href: httpUrl(l.url), target: '_blank', rel: 'noopener noreferrer' }, l.site + (l.language ? ` (${l.language})` : ''))))
          : h('p', { class: 'soft' }, 'AniList has no official streams listed for this show.'),
        links.length > 0 && h('p', { class: 'soft' }, 'Availability depends on your country and subscriptions.')),
      m.description && h('p', { class: 'desc' }, plain(m.description)),
      h('dl', { class: 'facts' }, fact('Format', FORMATS[m.format]), fact('Status', STATUS[m.status]), fact('Episodes', m.episodes),
        fact('Length', m.duration && `${m.duration} min`), fact('Season', season), fact('AniList score', m.averageScore && `${m.averageScore}%`),
        fact('Studio', m.studios.nodes.map(s => s.name).join(', ')), fact('Genres', m.genres.join(', '))),
      h('div', { class: 'row' },
        m.trailer?.site === 'youtube' && h('a', { class: 'btn', href: `https://www.youtube.com/watch?v=${encodeURIComponent(m.trailer.id)}`, target: '_blank', rel: 'noopener noreferrer' }, 'Trailer on YouTube'),
        httpUrl(m.siteUrl) && h('a', { class: 'btn', href: httpUrl(m.siteUrl), target: '_blank', rel: 'noopener noreferrer' }, 'View on AniList')))));
}

// Accept only well-formed entries, so a damaged backup can't break the app.
function cleanBackup(data) {
  const out = {};
  for (const e of Object.values(data?.list || {})) {
    const m = e?.media;
    if (!Number.isInteger(m?.id) || !m.title || !(e.status in LISTS)) continue;
    const str = v => typeof v === 'string' ? v : null, num = v => Number.isFinite(v) ? v : null;
    const n = m.nextAiringEpisode;
    out[m.id] = { status: e.status, progress: Math.max(0, Math.floor(num(e.progress) || 0)), score: Math.min(10, Math.max(0, num(e.score) || 0)), updated: num(e.updated) || 0,
      media: { id: m.id, title: { english: str(m.title.english), romaji: str(m.title.romaji) },
        coverImage: { large: httpUrl(m.coverImage?.large), color: str(m.coverImage?.color) }, format: str(m.format), status: str(m.status),
        episodes: num(m.episodes), averageScore: num(m.averageScore), seasonYear: num(m.seasonYear),
        nextAiringEpisode: n && num(n.airingAt) && num(n.episode) ? { airingAt: n.airingAt, episode: n.episode } : null } };
  }
  return out;
}
let installEvent;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; if (route().name === 'settings') render(); });
addEventListener('appinstalled', () => { installEvent = null; if (route().name === 'settings') render(); });
function settingsView() {
  const lang = h('select', { onchange: e => { settings.title = e.target.value; save(); } }, h('option', { value: 'english' }, 'English'), h('option', { value: 'romaji' }, 'Japanese (romaji)'));
  lang.value = settings.title;
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async e => {
    try {
      const incoming = cleanBackup(JSON.parse(await e.target.files[0].text()));
      const n = Object.keys(incoming).length;
      if (!n) throw 0;
      for (const [id, entry] of Object.entries(incoming)) if (!list[id] || entry.updated >= (list[id].updated || 0)) list[id] = entry;
      save(); toast(`Imported ${n} ${n === 1 ? 'show' : 'shows'}.`);
    } catch { toast("That file isn't a Tsugi backup."); }
    e.target.value = '';
  } });
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  view.replaceChildren(h('h1', {}, 'Settings'), h('div', { class: 'settings' },
    h('section', { class: 'panel' }, h('h2', {}, 'Install'), standalone ? h('p', {}, 'Tsugi is installed on this device.') : h('div', { class: 'steps' },
      installEvent && h('button', { class: 'btn main', onclick: async () => { const ev = installEvent; installEvent = null; await ev.prompt(); render(); } }, 'Install Tsugi'),
      h('p', {}, 'iPhone or iPad: tap Share, then Add to Home Screen.'), h('p', {}, 'Android: open the browser menu, then Install app.'),
      h('p', {}, 'Mac Safari: choose File, then Add to Dock.'), h('p', {}, 'Chrome or Edge on a computer: use the install icon in the address bar.'))),
    h('section', { class: 'panel' }, h('h2', {}, 'Titles'), h('label', { class: 'field' }, 'Show titles in', lang)),
    h('section', { class: 'panel' }, h('h2', {}, 'Move your watchlist'),
      h('p', {}, 'Your watchlist is stored only on this device. To use it on another one, export it here and import the file there. When both have a show, the newer entry is kept.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => {
        const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'tsugi', version: 1, list }, null, 2)], { type: 'application/json' }));
        const a = h('a', { href: url, download: 'tsugi-watchlist.json' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), MIN);
      } }, 'Export watchlist'), h('button', { class: 'btn', onclick: () => file.click() }, 'Import watchlist'), file)),
    h('p', { class: 'soft' }, 'Show data and covers come from AniList. Tsugi hosts no video and is not affiliated with AniList or any streaming service.')));
}

// ---------- routing ----------
let visited = 0, current = '';
const scrolls = {};
function route() {
  const [, name = 'schedule', arg] = location.hash.split('/');
  return { name: name || 'schedule', arg };
}
async function render() {
  const id = ++run, { name, arg } = route();
  const moved = current !== location.hash;
  current = location.hash;
  document.title = 'Tsugi: anime schedule and watchlist';
  document.querySelectorAll('[data-tab]').forEach(a => a.dataset.tab === name ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (moved) scrollTo(0, 0);
  try {
    if (name === 'browse') browseView();
    else if (name === 'list') await listView(id);
    else if (name === 'settings') settingsView();
    else if (name === 'anime' && /^\d+$/.test(arg)) await detailView(id, +arg);
    else await scheduleView(id);
  } catch (err) { if (id === run) view.replaceChildren(failure(err, render)); }
  if (moved && id === run && scrolls[current]) scrollTo(0, scrolls[current]);
}
document.addEventListener('click', e => { if (e.target.closest?.('a[href^="#"]')) scrolls[current] = scrollY; }, true);
addEventListener('hashchange', () => { visited++; render(); });
visited = 1;
render();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
