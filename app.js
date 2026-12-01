const SHEET_ID = '1feZ2FLcP7QGUhzy6pgrwyhSBDViXHk5h';
const SHEET_GID = '0';
const SHEET_URL = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/edit';
const GVIZ_URL = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/tq?tqx=out:json;responseHandler:__mcJsonp&gid=' + SHEET_GID;
const CSV_URL = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/export?format=csv&gid=' + SHEET_GID;
const DATA_CSV_URL = 'data/films.csv';
const TMDB_API = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p/';
const LS_KEY = 'moviecollection.tmdb.key';
const LS_CACHE = 'moviecollection.tmdb.cache.v1';
const LS_MATCH = 'moviecollection.tmdb.match.v1';

function freshFilters() {
  return {
    q: '', genres: [], directors: [], quality: [], countries: [],
    yearMin: null, yearMax: null, decade: '', ratingMin: 0, votesMin: 0,
    runtimeMin: null, runtimeMax: null, country: '', origLang: '',
    sources: [], codecs: [], subs: 'all', sizeMin: null, sizeMax: null,
    directorQ: '', tmdb: 'all', dupes: false
  };
}

const state = {
  records: [], movies: [], results: [],
  filters: freshFilters(),
  sortKey: 'title', sortDir: 1,
  detailsCache: {}, matchCache: {},
  notice: '', key: '', sheetLoadedAt: 0
};

function clean(v) { return (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim(); }
function stripWs(v) { return (v == null ? '' : String(v)).replace(/\s+/g, ''); }
function norm(v) { return clean(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function toNum(v) { const n = parseFloat(stripWs(v).replace(',', '.')); return isNaN(n) ? null : n; }
function toYear(v) { const n = parseInt(stripWs(v), 10); return isNaN(n) ? null : n; }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function parseCSV(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

function parseGviz(resp) {
  if (!resp || resp.status !== 'ok' || !resp.table) {
    const msg = resp && resp.errors ? resp.errors.map(e => e.detailed_message || e.message).join(' ; ') : 'réponse invalide';
    throw new Error(msg);
  }
  const t = resp.table;
  const rows = [];
  const labels = (t.cols || []).map(c => c.label || '');
  if (labels.some(l => l)) rows.push(labels);
  for (const r of (t.rows || [])) rows.push((r.c || []).map(c => (c && c.v != null) ? c.v : null));
  return rows;
}

const KNOWN_COLS = [
  { key: 'name', re: /film|titre|title|name|movie/ },
  { key: 'director', re: /director|realisateur/ },
  { key: 'year', re: /year|annee/ },
  { key: 'size', re: /size|taille|\bgo\b|\bgb\b/ },
  { key: 'subs', re: /subs|sous.?titres/ },
  { key: 'link', re: /link|archive|lien|url/ }
];
const FALLBACK_IDX = { name: 0, director: 1, year: 2, size: 3, subs: 4, link: 5 };

function rowsToSheet(rows) {
  let headerIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    const v = norm(rows[i] && rows[i][0]);
    if (v === 'film name' || v === 'film' || v === 'titre') { headerIdx = i; break; }
  }
  let notice = '', start = 0, headers;
  if (headerIdx >= 0) {
    start = headerIdx + 1;
    headers = rows[headerIdx].map(clean);
    for (let i = 0; i < headerIdx; i++) {
      const t = clean(rows[i] && rows[i][0]);
      if (t) notice = notice ? notice + ' ' + t : t;
    }
  } else {
    headers = ['Film Name', 'Director', 'Year', 'Size (GB)', 'EN Subs?', 'Archive.org Link'];
    start = 0;
  }
  const idx = {};
  const used = new Set();
  for (const k of KNOWN_COLS) {
    const i = headers.findIndex((h, j) => !used.has(j) && k.re.test(norm(h)));
    idx[k.key] = i >= 0 ? i : -1;
    if (i >= 0) used.add(i);
  }
  for (const k in FALLBACK_IDX) {
    if (idx[k] < 0 && !used.has(FALLBACK_IDX[k])) { idx[k] = FALLBACK_IDX[k]; used.add(FALLBACK_IDX[k]); }
  }
  const records = [];
  for (let i = start; i < rows.length; i++) {
    const r = rows[i] || [];
    const gi = k => idx[k] >= 0 ? idx[k] : FALLBACK_IDX[k];
    const name = clean(r[gi('name')]);
    const link = stripWs(r[gi('link')]);
    if (!name && !link) continue;
    const extras = [];
    for (let j = 0; j < headers.length; j++) {
      if (used.has(j)) continue;
      const v = clean(r[j]);
      if (v) extras.push({ label: headers[j] || ('Colonne ' + (j + 1)), value: v });
    }
    records.push({
      idx: records.length,
      raw: name,
      name: name,
      director: clean(r[gi('director')]),
      year: toYear(r[gi('year')]),
      size: toNum(r[gi('size')]),
      subs: norm(r[gi('subs')]),
      link: link,
      extras: extras,
      file: null
    });
  }
  return { notice: notice, headers: headers, records: records };
}

function parseFileName(raw, sheetYear) {
  let s = ' ' + clean(raw) + ' ';
  const out = { title: '', year: sheetYear || null, resolution: null, sources: [], codecs: [], audios: [], labels: [], group: null };
  const add = (arr, v) => { if (v && arr.indexOf(v) === -1) arr.push(v); };
  let m;
  m = s.match(/\b(?:4k|uhd)\b/i);
  if (m) { out.resolution = '2160p'; s = s.replace(m[0], ' '); }
  m = s.match(/\b(\d{3,4}p)\b/i);
  if (m) { out.resolution = m[1].toLowerCase(); s = s.replace(new RegExp(m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' '); }
  m = s.match(/\(\s*((?:19|20)\d{2})\s*\)/);
  if (m) {
    out.year = parseInt(m[1], 10);
    s = s.replace(m[0], ' ');
  } else {
    m = s.match(/\b((?:19|20)\d{2})\b/);
    if (m) {
      out.year = parseInt(m[1], 10);
      s = s.replace(new RegExp('\\b' + m[1] + '\\b'), ' ');
    }
  }
  if (!out.year && sheetYear) out.year = sheetYear;
  s = s.replace(/blu-?ray[\s.]*remux/gi, () => { add(out.sources, 'BluRay REMUX'); return ' '; });
  s = s.replace(/\bremux\b/gi, () => { add(out.sources, 'REMUX'); return ' '; });
  s = s.replace(/web[\s.-]*dl/gi, () => { add(out.sources, 'WEB-DL'); return ' '; });
  s = s.replace(/\bwebrip\b/gi, () => { add(out.sources, 'WEBRip'); return ' '; });
  s = s.replace(/\bhdtv\b/gi, () => { add(out.sources, 'HDTV'); return ' '; });
  s = s.replace(/\bbdrip\b/gi, () => { add(out.sources, 'BDRip'); return ' '; });
  s = s.replace(/\bdvd(?:rip)?\b/gi, () => { add(out.sources, 'DVD'); return ' '; });
  s = s.replace(/\b(?:hd)?cam\b/gi, () => { add(out.sources, 'CAM'); return ' '; });
  s = s.replace(/\bblu-?ray\b/gi, () => { add(out.sources, 'BluRay'); return ' '; });
  s = s.replace(/h\.?\s*265|hevc/gi, () => { add(out.codecs, 'H.265'); return ' '; });
  s = s.replace(/x\.?\s*265/gi, () => { add(out.codecs, 'x265'); return ' '; });
  s = s.replace(/h\.?\s*264|\bavc\b/gi, () => { add(out.codecs, 'H.264'); return ' '; });
  s = s.replace(/x\.?\s*264/gi, () => { add(out.codecs, 'x264'); return ' '; });
  s = s.replace(/mpeg-?\s*2/gi, () => { add(out.codecs, 'MPEG-2'); return ' '; });
  s = s.replace(/\bxvid\b/gi, () => { add(out.codecs, 'XviD'); return ' '; });
  s = s.replace(/\bdivx\b/gi, () => { add(out.codecs, 'DivX'); return ' '; });
  s = s.replace(/\bav1\b/gi, () => { add(out.codecs, 'AV1'); return ' '; });
  const audioRes = [
    [/dts-?hd[\s.]*ma/gi, 'DTS-HD MA'],
    [/dts-?hd/gi, 'DTS-HD'],
    [/truehd/gi, 'TRUEHD'],
    [/atmos/gi, 'ATMOS'],
    [/\bdts\b/gi, 'DTS'],
    [/\be-?ac-?\s?3\b/gi, 'E-AC-3'],
    [/\bddp?\d?(?:\.\d)?\b/gi, null],
    [/\baac\d?(?:\.\d)?\b/gi, null],
    [/\bac-?\s?3\b/gi, 'AC3'],
    [/\b(?:flac|lpcm|pcm|mp3)\b/gi, null]
  ];
  for (const pair of audioRes) {
    const re = pair[0], label = pair[1];
    s = s.replace(re, match => { add(out.audios, label || match.replace(/\s+/g, '').toUpperCase()); return ' '; });
  }
  s = s.replace(/(?:^|[\s.])(\d\.\d)(?=[\s.]|$)/g, (match, ch) => {
    const last = out.audios[out.audios.length - 1];
    if (last && last.indexOf('.') === -1) out.audios[out.audios.length - 1] = last + ' ' + ch;
    else add(out.audios, ch);
    return ' ';
  });
  const labelRes = [
    [/\bamzn\b|\bamazon\b/gi, 'AMZN'], [/\bnf\b|\bnetflix\b/gi, 'NETFLIX'], [/atvp|apple\s*tv/gi, 'APPLE TV+'],
    [/\bdsnp\b|\bdisney\b/gi, 'DISNEY+'], [/\bhmax\b|hbo\s*max/gi, 'HBO MAX'], [/\bhbo\b/gi, 'HBO'],
    [/\bhulu\b/gi, 'HULU'], [/\bcriterion\b/gi, 'CRITERION'], [/\bimax\b/gi, 'IMAX'], [/\b3d\b/gi, '3D']
  ];
  for (const pair of labelRes) {
    s = s.replace(pair[0], () => { add(out.labels, pair[1]); return ' '; });
  }
  m = s.match(/[\s.]+-\s*([A-Za-z0-9]{2,})\s*$/);
  if (m) { out.group = m[1].toUpperCase(); s = s.replace(m[0], ' '); }
  let title = s.replace(/[._]+/g, ' ').replace(/-+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!title) title = clean(raw);
  out.title = title;
  return out;
}

function qualityFacets(rec) {
  const out = [];
  if (rec.file.resolution) out.push(rec.file.resolution);
  for (const s of rec.file.sources) out.push(s);
  if (!out.length) out.push('Standard');
  return out;
}

function recKey(rec) { return norm(rec.name) + '|' + stripWs(rec.link); }

function buildMovies(records, matchCache, detailsCache) {
  const map = new Map();
  for (const rec of records) {
    const pf = parseFileName(rec.name, rec.year);
    rec.file = pf;
    const mid = matchCache[recKey(rec)] || 0;
    const gk = mid ? 'tmdb:' + mid : 'local:' + norm(pf.title) + '|' + (pf.year || '');
    let m = map.get(gk);
    if (!m) {
      const d = mid ? detailsCache[mid] : null;
      m = {
        key: gk,
        tmdbId: mid || null,
        title: d ? (d.title || d.original_title || pf.title) : pf.title,
        originalTitle: d ? (d.original_title || '') : '',
        year: rec.year || (d && d.release_date ? parseInt(d.release_date.slice(0, 4), 10) : null) || pf.year || null,
        rating: d ? d.vote_average : null,
        votes: d ? (d.vote_count || 0) : 0,
        popularity: d ? (d.popularity || 0) : 0,
        runtime: d ? (d.runtime || null) : null,
        overview: d ? (d.overview || '') : '',
        poster: d ? d.poster_path : null,
        backdrop: d ? d.backdrop_path : null,
        genres: d && d.genres ? d.genres.map(g => g.name) : [],
        countries: d && d.production_countries ? d.production_countries.map(c => c.name) : [],
        languages: d && d.spoken_languages ? d.spoken_languages.map(l => l.name || l.iso_639_1) : [],
        origLang: d ? (d.original_language || '') : '',
        directors: [],
        cast: [],
        files: []
      };
      if (d && d.credits) {
        m.cast = (d.credits.cast || []).slice(0, 12).map(c => c.name);
        m.directors = (d.credits.crew || []).filter(c => c.job === 'Director').map(c => c.name);
      }
      map.set(gk, m);
    }
    m.files.push(rec);
    if (rec.director) {
      for (const dd of rec.director.split(',')) {
        const d = clean(dd);
        if (d && m.directors.indexOf(d) === -1) m.directors.push(d);
      }
    }
  }
  const movies = Array.from(map.values());
  for (const m of movies) {
    m.sizeTotal = m.files.reduce((a, f) => a + (f.size || 0), 0);
    m.searchText = norm([
      m.title, m.originalTitle, m.overview, m.directors.join(' '), m.cast.join(' '),
      m.genres.join(' '), m.countries.join(' '), m.origLang,
      m.files.map(f => f.name + ' ' + f.director + ' ' + (f.file ? f.file.title : '') + ' ' + f.link).join(' ')
    ].join(' '));
  }
  return movies;
}

function filePasses(f, fl) {
  const pf = f.file || parseFileName(f.name, f.year);
  if (fl.quality.length && !fl.quality.some(v => qualityFacets(f).indexOf(v) !== -1)) return false;
  if (fl.sources.length && !fl.sources.some(s => pf.sources.indexOf(s) !== -1)) return false;
  if (fl.codecs.length && !fl.codecs.some(c => pf.codecs.indexOf(c) !== -1)) return false;
  if (fl.subs === 'yes' && f.subs !== 'yes') return false;
  if (fl.subs === 'no' && f.subs === 'yes') return false;
  if (fl.sizeMin != null && (f.size == null || f.size < fl.sizeMin)) return false;
  if (fl.sizeMax != null && (f.size == null || f.size > fl.sizeMax)) return false;
  return true;
}

function moviePasses(m, fl) {
  if (fl.q && m.searchText.indexOf(norm(fl.q)) === -1) return false;
  if (fl.yearMin != null && (m.year == null || m.year < fl.yearMin)) return false;
  if (fl.yearMax != null && (m.year == null || m.year > fl.yearMax)) return false;
  if (fl.decade) {
    if (m.year == null) return false;
    if (Math.floor(m.year / 10) * 10 + 's' !== fl.decade) return false;
  }
  if (fl.ratingMin > 0 && (m.rating == null || m.rating < fl.ratingMin)) return false;
  if (fl.votesMin > 0 && m.votes < fl.votesMin) return false;
  if (fl.runtimeMin != null && (m.runtime == null || m.runtime < fl.runtimeMin)) return false;
  if (fl.runtimeMax != null && (m.runtime == null || m.runtime > fl.runtimeMax)) return false;
  if (fl.country && m.countries.indexOf(fl.country) === -1) return false;
  if (fl.origLang && m.origLang !== fl.origLang) return false;
  if (fl.directorQ) {
    const n = norm(fl.directorQ);
    if (!m.directors.some(d => norm(d).indexOf(n) !== -1)) return false;
  }
  if (fl.genres.length && !fl.genres.some(g => m.genres.indexOf(g) !== -1)) return false;
  if (fl.directors.length && !fl.directors.some(d => m.directors.indexOf(d) !== -1)) return false;
  if (fl.countries.length) {
    const cl = m.countries.concat(m.origLang ? [m.origLang.toUpperCase()] : []);
    if (!fl.countries.some(c => cl.indexOf(c) !== -1)) return false;
  }
  if (fl.tmdb === 'matched' && !m.tmdbId) return false;
  if (fl.tmdb === 'unmatched' && m.tmdbId) return false;
  if (fl.dupes && m.files.length < 2) return false;
  return true;
}

function applyFilters(movies, fl) {
  const res = [];
  for (const m of movies) {
    if (!moviePasses(m, fl)) continue;
    const vis = m.files.filter(f => filePasses(f, fl));
    const fileFiltered = fl.quality.length || fl.sources.length || fl.codecs.length ||
      fl.subs !== 'all' || fl.sizeMin != null || fl.sizeMax != null;
    if (fileFiltered && vis.length === 0) continue;
    res.push({ movie: m, files: vis });
  }
  return res;
}

function computeFacets(movies, fl) {
  const out = { genres: new Map(), directors: new Map(), quality: new Map(), countries: new Map(), sources: new Map(), codecs: new Map() };
  const count = (map, v) => map.set(v, (map.get(v) || 0) + 1);
  const base = applyFilters(movies, fl);
  for (const r of base) {
    r.movie.genres.forEach(g => count(out.genres, g));
    r.movie.directors.forEach(d => count(out.directors, d));
    const cl = r.movie.countries.concat(r.movie.origLang ? [r.movie.origLang.toUpperCase()] : []);
    cl.forEach(c => count(out.countries, c));
  }
  const noQ = applyFilters(movies, Object.assign({}, fl, { quality: [] }));
  for (const r of noQ) for (const f of r.files) qualityFacets(f).forEach(q => count(out.quality, q));
  const noS = applyFilters(movies, Object.assign({}, fl, { sources: [] }));
  for (const r of noS) for (const f of r.files) (f.file ? f.file.sources : []).forEach(s => count(out.sources, s));
  const noC = applyFilters(movies, Object.assign({}, fl, { codecs: [] }));
  for (const r of noC) for (const f of r.files) (f.file ? f.file.codecs : []).forEach(c => count(out.codecs, c));
  return out;
}

function sortResults(list, sortKey, dir) {
  const arr = list.slice();
  const val = r => {
    const m = r.movie;
    switch (sortKey) {
      case 'year': return m.year == null ? -Infinity : m.year;
      case 'rating': return m.rating == null ? -Infinity : m.rating;
      case 'popularity': return m.popularity || 0;
      case 'votes': return m.votes || 0;
      case 'size': return m.sizeTotal;
      case 'files': return m.files.length;
      case 'added': return -m.files[0].idx;
      default: return norm(m.title);
    }
  };
  arr.sort((a, b) => {
    const va = val(a), vb = val(b);
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
    return String(va).localeCompare(String(vb), 'fr') * dir;
  });
  return arr;
}

function tmdbImg(path, size) { return path ? TMDB_IMG + size + path : null; }

async function tmdbGet(path, params, key) {
  const url = TMDB_API + path + '?api_key=' + encodeURIComponent(key) + '&language=fr-FR' + (params ? '&' + params : '');
  const res = await fetch(url);
  if (!res.ok) throw new Error('TMDB HTTP ' + res.status);
  return res.json();
}

function tmdbSearch(title, year, key) {
  let p = 'query=' + encodeURIComponent(title) + '&include_adult=true&page=1';
  if (year) p += '&year=' + year;
  return tmdbGet('/search/movie', p, key).then(d => d.results || []);
}

function pickBest(results, year) {
  if (!results || !results.length) return null;
  const scored = results.map(r => {
    const ry = r.release_date ? parseInt(r.release_date.slice(0, 4), 10) : null;
    const yd = year && ry ? Math.abs(ry - year) : 99;
    return { r: r, score: yd * 1000 - (r.popularity || 0) };
  });
  scored.sort((a, b) => a.score - b.score);
  return scored[0].r;
}

function trimDetails(d) {
  return {
    id: d.id, title: d.title, original_title: d.original_title, overview: d.overview,
    poster_path: d.poster_path, backdrop_path: d.backdrop_path, release_date: d.release_date,
    vote_average: d.vote_average, vote_count: d.vote_count, popularity: d.popularity,
    runtime: d.runtime, genres: d.genres, original_language: d.original_language,
    production_countries: d.production_countries, spoken_languages: d.spoken_languages,
    credits: d.credits ? {
      cast: (d.credits.cast || []).slice(0, 12),
      crew: (d.credits.crew || []).filter(c => c.job === 'Director')
    } : null
  };
}

async function matchTMDB(records, key, detailsCache, matchCache, onProgress) {
  const uniq = new Map();
  for (const rec of records) {
    const k = recKey(rec);
    if (matchCache[k] !== undefined) continue;
    const pf = parseFileName(rec.name, rec.year);
    const qk = norm(pf.title) + '|' + (pf.year || '');
    if (!uniq.has(qk)) uniq.set(qk, { title: pf.title, year: pf.year || rec.year, recs: [] });
    uniq.get(qk).recs.push(rec);
  }
  const entries = Array.from(uniq.values());
  let done = 0, errors = 0;
  const BATCH = 4;
  for (let i = 0; i < entries.length; i += BATCH) {
    await Promise.all(entries.slice(i, i + BATCH).map(async e => {
      try {
        let best = pickBest(await tmdbSearch(e.title, e.year, key), e.year);
        if (!best && e.year) best = pickBest(await tmdbSearch(e.title, null, key), null);
        if (best) {
          if (!detailsCache[best.id]) detailsCache[best.id] = trimDetails(await tmdbGet('/movie/' + best.id, 'append_to_response=credits', key));
          for (const rec of e.recs) matchCache[recKey(rec)] = best.id;
        } else {
          for (const rec of e.recs) matchCache[recKey(rec)] = 0;
        }
      } catch (err) {
        errors++;
        for (const rec of e.recs) matchCache[recKey(rec)] = 0;
      }
      done++;
      if (onProgress) onProgress(done, entries.length, errors);
    }));
    if (i + BATCH < entries.length) await sleep(250);
  }
  return { total: entries.length, errors: errors };
}

function estimateBitrate(sizeGB, runtimeMin) {
  if (!sizeGB || !runtimeMin) return null;
  return (sizeGB * 1024 * 8) / (runtimeMin * 60);
}

function toCSV(results) {
  const esc = v => {
    v = v == null ? '' : String(v);
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  const head = ['Film', 'Titre original', 'Année', 'ID TMDB', 'Note TMDB', 'Votes', 'Durée (min)', 'Genres', 'Pays', 'Langues', 'Langue orig.', 'Réalisateurs', 'Acteurs', 'Synopsis', 'Nom du fichier', 'Résolution', 'Source', 'Codec', 'Audio', 'Label', 'Taille (Go)', 'Débit estimé (Mb/s)', 'Sous-titres EN', 'Lien Archive.org'];
  const lines = [head.join(',')];
  for (const r of results) {
    const m = r.movie;
    const base = [m.title, m.originalTitle, m.year == null ? '' : m.year, m.tmdbId || '', m.rating == null ? '' : m.rating, m.votes, m.runtime == null ? '' : m.runtime, m.genres.join('; '), m.countries.join('; '), m.languages.join('; '), m.origLang, m.directors.join('; '), m.cast.join('; '), m.overview];
    for (const f of r.files) {
      const pf = f.file || { resolution: '', sources: [], codecs: [], audios: [], labels: '' };
      const br = estimateBitrate(f.size, m.runtime);
      const extraLabels = f.extras.map(e => e.label + '=' + e.value).join('; ');
      lines.push(base.concat([
        f.name, pf.resolution || '', pf.sources.join('; '), pf.codecs.join('; '), pf.audios.join('; '),
        pf.labels ? pf.labels.join('; ') : '', f.size == null ? '' : f.size, br == null ? '' : br.toFixed(1),
        f.subs, f.link, extraLabels
      ]).map(esc).join(','));
    }
  }
  return '\uFEFF' + lines.join('\r\n');
}

function loadLS(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
function saveLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
function removeLS(k) { try { localStorage.removeItem(k); } catch (e) {} }

function loadJsonp() {
  return new Promise((resolve, reject) => {
    const cb = '__mcJsonp';
    const script = document.createElement('script');
    const timer = setTimeout(() => { done(); reject(new Error('délai dépassé')); }, 25000);
    function done() {
      clearTimeout(timer);
      window[cb] = undefined;
      if (script.parentNode) script.parentNode.removeChild(script);
    }
    window[cb] = resp => { done(); try { resolve(parseGviz(resp)); } catch (e) { reject(e); } };
    script.onerror = () => { done(); reject(new Error('erreur réseau')); };
    script.src = GVIZ_URL + '&_=' + Date.now();
    document.head.appendChild(script);
  });
}

function $(id) { return document.getElementById(id); }
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function showOverlay(msg) { $('overlayText').textContent = msg; $('overlay').hidden = false; }
function hideOverlay() { $('overlay').hidden = true; }
function setLoadStatus(msg) { $('loadStatus').textContent = msg || ''; }

function rebuildMovies() {
  state.movies = buildMovies(state.records, state.matchCache, state.detailsCache);
}

function renderAll() {
  syncFilterInputs();
  state.results = sortResults(applyFilters(state.movies, state.filters), state.sortKey, state.sortDir);
  renderFacets();
  renderDynamicFilters();
  renderStats();
  renderCountryLangOptions();
  renderGrid();
}

function renderStats() {
  const nMovies = state.results.length;
  const nFiles = state.results.reduce((a, r) => a + r.files.length, 0);
  const totalGB = state.results.reduce((a, r) => a + r.files.reduce((x, f) => x + (f.size || 0), 0), 0);
  const withSubs = state.results.reduce((a, r) => a + r.files.filter(f => f.subs === 'yes').length, 0);
  const unmatched = state.movies.filter(m => !m.tmdbId).length;
  $('stats').textContent = nMovies + ' film(s) · ' + nFiles + ' fichier(s) (sur ' + state.records.length + ' lignes de la feuille) · ' +
    totalGB.toFixed(1) + ' Go · ' + withSubs + ' avec sous-titres EN' +
    (state.key ? ' · ' + unmatched + ' non identifiés TMDB' : ' · TMDB non configuré');
}

function renderFacets() {
  const facets = computeFacets(state.movies, state.filters);
  const def = [
    { key: 'genres', label: 'Genres', map: facets.genres, sel: state.filters.genres },
    { key: 'directors', label: 'Réalisateurs', map: facets.directors, sel: state.filters.directors },
    { key: 'quality', label: 'Qualité / source', map: facets.quality, sel: state.filters.quality },
    { key: 'countries', label: 'Pays / langue', map: facets.countries, sel: state.filters.countries }
  ];
  const box = $('facets');
  box.textContent = '';
  for (const d of def) {
    if (!d.map.size) continue;
    const wrap = el('div', 'facet');
    wrap.appendChild(el('h3', '', d.label));
    const chips = el('div', 'chips');
    const entries = Array.from(d.map.entries()).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'fr'));
    for (const pair of entries.slice(0, 40)) {
      const val = pair[0], cnt = pair[1];
      const chip = el('button', 'chip' + (d.sel.indexOf(val) !== -1 ? ' on' : ''), val + ' (' + cnt + ')');
      chip.type = 'button';
      chip.addEventListener('click', () => {
        const i = d.sel.indexOf(val);
        if (i === -1) d.sel.push(val); else d.sel.splice(i, 1);
        renderAll();
      });
      chips.appendChild(chip);
    }
    if (entries.length > 40) chips.appendChild(el('span', 'more', '+ ' + (entries.length - 40) + ' de plus…'));
    wrap.appendChild(chips);
    box.appendChild(wrap);
  }
}

function renderDynamicFilters() {
  const facets = computeFacets(state.movies, state.filters);
  const fill = (id, map, sel) => {
    const box = $(id);
    box.textContent = '';
    const entries = Array.from(map.entries()).sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'fr'));
    for (const pair of entries.slice(0, 40)) {
      const val = pair[0];
      const chip = el('button', 'chip' + (sel.indexOf(val) !== -1 ? ' on' : ''), val + ' (' + pair[1] + ')');
      chip.type = 'button';
      chip.addEventListener('click', () => {
        const i = sel.indexOf(val);
        if (i === -1) sel.push(val); else sel.splice(i, 1);
        renderAll();
      });
      box.appendChild(chip);
    }
  };
  fill('fSources', facets.sources, state.filters.sources);
  fill('fCodecs', facets.codecs, state.filters.codecs);
}

function renderCountryLangOptions() {
  const countries = new Set();
  const langs = new Set();
  for (const m of state.movies) {
    m.countries.forEach(c => countries.add(c));
    if (m.origLang) langs.add(m.origLang);
  }
  const fillSel = (id, set, current) => {
    const sel = $(id);
    const keep = sel.value;
    sel.textContent = '';
    sel.appendChild(new Option('Tous', ''));
    Array.from(set).sort((a, b) => a.localeCompare(b, 'fr')).forEach(v => sel.appendChild(new Option(v, v)));
    sel.value = countries.has(keep) || langs.has(keep) ? keep : (current || '');
  };
  fillSel('fCountry', countries, state.filters.country);
  fillSel('fOrigLang', langs, state.filters.origLang);
}

function posterBox(path, title, cls) {
  const box = el('div', cls || 'poster');
  const src = tmdbImg(path, 'w342');
  if (src) {
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.alt = title;
    img.src = src;
    img.onerror = () => { img.remove(); box.appendChild(el('div', 'ph', title)); };
    box.appendChild(img);
  } else {
    box.appendChild(el('div', 'ph', title));
  }
  return box;
}

function renderGrid() {
  const grid = $('grid');
  grid.textContent = '';
  $('empty').hidden = state.results.length !== 0;
  for (const r of state.results) {
    const m = r.movie;
    const card = el('article', 'card');
    card.appendChild(posterBox(m.poster, m.title));
    const body = el('div', 'card-body');
    const h = el('h3', '', m.title + ' ');
    h.appendChild(el('span', 'year', m.year != null ? '(' + m.year + ')' : ''));
    if (!m.tmdbId) h.appendChild(el('span', 'unmatched-tag', 'non identifié TMDB'));
    body.appendChild(h);
    const meta = el('div', 'meta');
    if (m.rating != null) meta.appendChild(el('span', 'rate', '★ ' + m.rating.toFixed(1) + (m.votes ? ' (' + m.votes + ' votes)' : '')));
    if (m.runtime != null) meta.appendChild(el('span', '', m.runtime + ' min'));
    meta.appendChild(el('span', '', r.files.length + ' fichier' + (r.files.length > 1 ? 's' : '') + ' · ' + m.sizeTotal.toFixed(1) + ' Go'));
    body.appendChild(meta);
    if (m.genres.length) {
      const g = el('div', 'genres');
      for (const ge of m.genres.slice(0, 4)) g.appendChild(el('span', 'gchip', ge));
      body.appendChild(g);
    }
    if (m.overview) body.appendChild(el('p', 'overview', m.overview));
    const fl = el('div', 'filesline', r.files.slice(0, 3).map(f => (f.file && f.file.resolution ? f.file.resolution + ' ' : '') + (f.size != null ? f.size + ' Go' : '')).join(' · ') + (r.files.length > 3 ? ' · …' : ''));
    body.appendChild(fl);
    card.appendChild(body);
    card.addEventListener('click', () => openModal(m, r.files));
    grid.appendChild(card);
  }
}

function openModal(m, files) {
  const box = $('modalBox');
  box.textContent = '';
  const close = el('button', 'mclose', '✕ Fermer');
  close.type = 'button';
  close.addEventListener('click', e => { e.stopPropagation(); $('modal').hidden = true; });
  box.appendChild(close);
  const back = el('div', 'mback');
  const bsrc = tmdbImg(m.backdrop, 'w780');
  if (bsrc) back.style.backgroundImage = 'url(' + bsrc + ')';
  box.appendChild(back);
  const head = el('div', 'mhead');
  head.appendChild(posterBox(m.poster, m.title, 'mposter'));
  const ht = el('div', 'mtitle');
  const h2 = el('h2', '', m.title + (m.year != null ? ' (' + m.year + ')' : ''));
  ht.appendChild(h2);
  ht.appendChild(el('div', 'sub', (m.originalTitle && m.originalTitle !== m.title ? m.originalTitle + ' · ' : '') +
    (m.tmdbId ? 'TMDB #' + m.tmdbId + ' · ' : 'non identifié TMDB · ') +
    (m.directors.length ? 'réal. ' + m.directors.join(', ') : '')));
  head.appendChild(ht);
  box.appendChild(head);
  const body = el('div', 'mbody');
  const kv = el('div', 'kvgrid');
  const addKV = (k, v) => {
    if (v == null || v === '') return;
    const w = el('div');
    w.appendChild(el('div', 'k', k));
    w.appendChild(el('div', 'v', String(v)));
    kv.appendChild(w);
  };
  addKV('Note TMDB', m.rating != null ? '★ ' + m.rating.toFixed(1) + ' / 10 (' + m.votes + ' votes)' : null);
  addKV('Durée', m.runtime != null ? m.runtime + ' min' : null);
  addKV('Année', m.year);
  addKV('Genres', m.genres.join(', '));
  addKV('Pays', m.countries.join(', '));
  addKV('Langues', m.languages.join(', '));
  addKV('Langue orig.', m.origLang ? m.origLang.toUpperCase() : null);
  addKV('Réalisateurs', m.directors.join(', '));
  addKV('Acteurs', m.cast.join(', '));
  addKV('Taille totale', m.sizeTotal.toFixed(1) + ' Go');
  addKV('Fichiers', m.files.length);
  body.appendChild(kv);
  if (m.overview) body.appendChild(el('p', 'moview', m.overview));
  if (m.tmdbId) {
    const a = el('a', '', 'Voir sur TMDB →');
    a.href = 'https://www.themoviedb.org/movie/' + m.tmdbId;
    a.target = '_blank';
    a.rel = 'noopener';
    body.appendChild(a);
  }
  body.appendChild(el('h3', '', 'Fichiers (' + files.length + ')'));
  const wrap = el('div', 'filetable-wrap');
  const table = el('table', 'files');
  const thead = el('thead');
  const htr = el('tr');
  for (const htxt of ['Fichier', 'Qualité', 'Source', 'Codec', 'Audio', 'Taille', 'Ss-titres EN', 'Lien']) htr.appendChild(el('th', '', htxt));
  thead.appendChild(htr);
  table.appendChild(thead);
  const tb = el('tbody');
  for (const f of files) {
    const pf = f.file || parseFileName(f.name, f.year);
    const tr = el('tr');
    const nameTd = el('td');
    nameTd.appendChild(el('div', 'fname', f.name));
    if (f.extras.length) nameTd.appendChild(el('div', 'fextra', f.extras.map(e => e.label + ': ' + e.value).join(' · ')));
    if (f.director) nameTd.appendChild(el('div', 'fextra', 'réal. ' + f.director));
    tr.appendChild(nameTd);
    const qTd = el('td');
    if (pf.resolution) qTd.appendChild(el('span', 'tag res', pf.resolution));
    for (const s of pf.sources) qTd.appendChild(el('span', 'tag src', s));
    for (const l of pf.labels) qTd.appendChild(el('span', 'tag', l));
    if (!qTd.childNodes.length) qTd.textContent = '—';
    tr.appendChild(qTd);
    const srcTd = el('td');
    for (const s of pf.sources) srcTd.appendChild(el('span', 'tag src', s));
    tr.appendChild(srcTd);
    const cTd = el('td');
    for (const c of pf.codecs) cTd.appendChild(el('span', 'tag', c));
    tr.appendChild(cTd);
    const aTd = el('td');
    for (const a of pf.audios) aTd.appendChild(el('span', 'tag', a));
    if (pf.group) aTd.appendChild(el('span', 'tag', pf.group));
    tr.appendChild(aTd);
    const szTd = el('td');
    szTd.appendChild(el('div', 'sz', f.size != null ? f.size.toFixed(2) + ' Go' : '—'));
    const br = estimateBitrate(f.size, m.runtime);
    if (br != null) szTd.appendChild(el('div', 'br', '≈ ' + br.toFixed(1) + ' Mb/s'));
    tr.appendChild(szTd);
    const subsTd = el('td');
    subsTd.appendChild(el('span', f.subs === 'yes' ? 'subs-yes' : 'subs-no', f.subs === 'yes' ? 'oui' : (f.subs || '—')));
    tr.appendChild(subsTd);
    const lTd = el('td');
    if (/^https?:\/\//i.test(f.link)) {
      const a = el('a', '', f.link.replace(/^https?:\/\//i, ''));
      a.href = f.link;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.title = f.link;
      lTd.appendChild(a);
    } else lTd.textContent = f.link || '—';
    tr.appendChild(lTd);
    tb.appendChild(tr);
  }
  table.appendChild(tb);
  wrap.appendChild(table);
  body.appendChild(wrap);
  box.appendChild(body);
  $('modal').hidden = false;
}

function readFiltersFromInputs() {
  const f = state.filters;
  f.q = $('q').value;
  f.yearMin = parseYearInput($('fYearMin').value);
  f.yearMax = parseYearInput($('fYearMax').value);
  f.decade = $('fDecade').value;
  f.ratingMin = parseFloat($('fRatingMin').value) || 0;
  f.votesMin = parseInt($('fVotesMin').value, 10) || 0;
  f.runtimeMin = parseYearInput($('fRuntimeMin').value);
  f.runtimeMax = parseYearInput($('fRuntimeMax').value);
  f.country = $('fCountry').value;
  f.origLang = $('fOrigLang').value;
  f.directorQ = $('fDirectorQ').value;
  f.subs = $('fSubs').value;
  f.sizeMin = parseNumInput($('fSizeMin').value);
  f.sizeMax = parseNumInput($('fSizeMax').value);
  f.tmdb = $('fTmdb').value;
  f.dupes = $('fDupes').checked;
}

function parseYearInput(v) { if (v === '') return null; const n = parseInt(v, 10); return isNaN(n) ? null : n; }
function parseNumInput(v) { if (v === '') return null; const n = parseFloat(v); return isNaN(n) ? null : n; }

function syncFilterInputs() {
  const f = state.filters;
  $('q').value = f.q;
  $('fYearMin').value = f.yearMin == null ? '' : f.yearMin;
  $('fYearMax').value = f.yearMax == null ? '' : f.yearMax;
  $('fDecade').value = f.decade;
  $('fRatingMin').value = f.ratingMin;
  $('fRatingMinVal').textContent = f.ratingMin;
  $('fVotesMin').value = String(f.votesMin);
  $('fRuntimeMin').value = f.runtimeMin == null ? '' : f.runtimeMin;
  $('fRuntimeMax').value = f.runtimeMax == null ? '' : f.runtimeMax;
  $('fCountry').value = f.country;
  $('fOrigLang').value = f.origLang;
  $('fDirectorQ').value = f.directorQ;
  $('fSubs').value = f.subs;
  $('fSizeMin').value = f.sizeMin == null ? '' : f.sizeMin;
  $('fSizeMax').value = f.sizeMax == null ? '' : f.sizeMax;
  $('fTmdb').value = f.tmdb;
  $('fDupes').checked = f.dupes;
}

function exportCSV() {
  const blob = new Blob([toCSV(state.results)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'moviecollection-export.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function loadLocalRows() {
  try {
    const res = await fetch(DATA_CSV_URL);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return parseCSV(await res.text());
  } catch (e) {
    if (typeof window !== 'undefined' && window.__FILMS_CSV__) return parseCSV(window.__FILMS_CSV__);
    throw e;
  }
}

async function loadLiveRows() {
  try {
    return await loadJsonp();
  } catch (e1) {
    const res = await fetch(CSV_URL + '&_=' + Date.now());
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return parseCSV(await res.text());
  }
}

async function runMatching(force) {
  if (!state.key) return;
  showOverlay('Appairage avec TMDB…');
  if (force) {
    state.matchCache = {};
    state.detailsCache = {};
  }
  const res = await matchTMDB(state.records, state.key, state.detailsCache, state.matchCache, (done, total, errs) => {
    showOverlay('Appairage avec TMDB : ' + done + ' / ' + total + (errs ? ' (' + errs + ' erreur(s))' : ''));
  });
  saveLS(LS_CACHE, state.detailsCache);
  saveLS(LS_MATCH, state.matchCache);
  rebuildMovies();
  hideOverlay();
  setLoadStatus(res.total > 0 ? 'TMDB : ' + res.total + ' titres appairés, ' + res.errors + ' erreur(s).' : '');
  renderAll();
}

function applyRows(rows, origin) {
  const sheet = rowsToSheet(rows);
  state.notice = sheet.notice;
  state.records = sheet.records;
  state.sheetLoadedAt = Date.now();
  const n = $('notice');
  if (state.notice) { n.textContent = state.notice; n.hidden = false; } else n.hidden = true;
  $('loadedAt').textContent = new Date().toLocaleString('fr-FR');
  state.detailsCache = loadLS(LS_CACHE) || {};
  state.matchCache = loadLS(LS_MATCH) || {};
  rebuildMovies();
  hideOverlay();
  $('keyBanner').hidden = !!state.key;
  let status = 'Source : ' + origin;
  if (!state.key) status += ' · TMDB non configuré (bouton TMDB pour activer posters/notes/genres)';
  setLoadStatus(status);
  renderAll();
  if (state.key) runMatching(false);
}

async function loadAll(source) {
  showOverlay(source === 'live' ? 'Synchronisation avec Google Sheets…' : 'Chargement du catalogue local…');
  let rows, origin;
  try {
    if (source === 'live') {
      rows = await loadLiveRows();
      origin = 'feuille Google Sheets (en direct)';
    } else {
      rows = await loadLocalRows();
      const meta = typeof window !== 'undefined' ? window.__FILMS_META__ : null;
      origin = 'snapshot local data/films.csv' + (meta && meta.generatedAt ? ' (généré le ' + new Date(meta.generatedAt).toLocaleDateString('fr-FR') + ')' : '');
    }
  } catch (e) {
    hideOverlay();
    setLoadStatus('Impossible de charger les données (' + e.message + '). Vérifiez que data/films.csv est présent à côté de index.html.');
    return;
  }
  applyRows(rows, origin);
}

function saveKey(k) {
  state.key = k;
  if (k) saveLS(LS_KEY, k); else removeLS(LS_KEY);
  $('keyBanner').hidden = true;
  updateTmdbStatus();
}

function updateTmdbStatus() {
  $('tmdbStatus').textContent = state.key
    ? 'Clé TMDB enregistrée localement (' + Object.keys(state.detailsCache).length + ' fiches TMDB en cache). Elle n\'est jamais affichée ni transmise ailleurs que vers api.themoviedb.org.'
    : 'Aucune clé enregistrée. Le catalogue affiche uniquement les données de la feuille.';
}

function init() {
  state.key = loadLS(LS_KEY) || '';
  $('sheetLink').href = SHEET_URL;
  $('sheetBadge').textContent = 'feuille : ' + SHEET_ID.slice(0, 8) + '… (gid ' + SHEET_GID + ')';
  let debounce = null;
  $('q').addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { readFiltersFromInputs(); renderAll(); }, 150);
  });
  $('sort').addEventListener('change', () => { state.sortKey = $('sort').value; renderAll(); });
  $('sortDir').addEventListener('click', () => {
    state.sortDir = -state.sortDir;
    $('sortDir').textContent = state.sortDir === 1 ? '▼' : '▲';
    renderAll();
  });
  $('btnAdvanced').addEventListener('click', () => { $('advanced').hidden = !$('advanced').hidden; });
  const advInputs = ['fYearMin', 'fYearMax', 'fDecade', 'fRatingMin', 'fVotesMin', 'fRuntimeMin', 'fRuntimeMax', 'fCountry', 'fOrigLang', 'fDirectorQ', 'fSubs', 'fSizeMin', 'fSizeMax', 'fTmdb', 'fDupes'];
  for (const id of advInputs) {
    $(id).addEventListener('input', () => {
      if (id === 'fRatingMin') $('fRatingMinVal').textContent = $('fRatingMin').value;
      clearTimeout(debounce);
      debounce = setTimeout(() => { readFiltersFromInputs(); renderAll(); }, 150);
    });
    $(id).addEventListener('change', () => { readFiltersFromInputs(); renderAll(); });
  }
  $('btnResetFilters').addEventListener('click', () => {
    state.filters = freshFilters();
    renderAll();
  });
  $('btnExport').addEventListener('click', exportCSV);
  $('btnReload').addEventListener('click', () => loadAll('local'));
  $('btnSyncLive').addEventListener('click', () => loadAll('live'));
  $('btnSaveKey').addEventListener('click', () => {
    const k = $('tmdbKeyInput').value.trim();
    if (!k) return;
    saveKey(k);
    loadAll('local');
  });
  $('btnSkipKey').addEventListener('click', () => { $('keyBanner').hidden = true; });
  $('btnTmdb').addEventListener('click', () => { updateTmdbStatus(); $('tmdbModal').hidden = false; });
  $('btnCloseTmdb').addEventListener('click', () => { $('tmdbModal').hidden = true; });
  $('btnSaveKey2').addEventListener('click', () => {
    const k = $('tmdbKeyInput2').value.trim();
    if (k) { saveKey(k); runMatching(true); }
    $('tmdbModal').hidden = true;
  });
  $('btnClearKey').addEventListener('click', () => {
    saveKey('');
    removeLS(LS_CACHE);
    removeLS(LS_MATCH);
    state.detailsCache = {};
    state.matchCache = {};
    rebuildMovies();
    renderAll();
    $('keyBanner').hidden = false;
  });
  $('btnRefetchTmdb').addEventListener('click', () => { $('tmdbModal').hidden = true; runMatching(true); });
  $('modal').addEventListener('click', e => { if (e.target === $('modal')) $('modal').hidden = true; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { $('modal').hidden = true; $('tmdbModal').hidden = true; } });
  updateTmdbStatus();
  loadAll('local');
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') init();
