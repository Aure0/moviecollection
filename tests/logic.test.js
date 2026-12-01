const fs = require('fs');
const src = fs.readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
eval(src);

let failures = 0;
function eq(actual, expected, label) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) console.log('ok   - ' + label);
  else { failures++; console.log('FAIL - ' + label + '\n  expected: ' + e + '\n  actual:   ' + a); }
}

// --- parseFileName : vrais exemples issus de la feuille ---
let p = parseFileName('Homeland: Iraq Year Zero (2016)', 2016);
eq([p.title, p.year, p.resolution, p.sources], ['Homeland: Iraq Year Zero', 2016, null, []], 'nom simple avec année entre parenthèses');

p = parseFileName("Where Is The Friend's House? (1987) BluRay REMUX", 1987);
eq([p.title, p.year, p.sources], ["Where Is The Friend's House?", 1987, ['BluRay REMUX']], 'BluRay REMUX');

p = parseFileName('Is.God.Is.2026.2160p.AMZN.WEB.DL.DDP5.1.H.265', 2026);
eq([p.title, p.year, p.resolution, p.sources, p.labels, p.audios, p.codecs],
   ['Is God Is', 2026, '2160p', ['WEB-DL'], ['AMZN'], ['DDP5.1'], ['H.265']], 'nom scene à points (AMZN WEB-DL DDP5.1 H.265)');

p = parseFileName('All.That.Jazz.1979.1080p.BluRay..REMUX.AVC.DTS-HD.MA.3.0', 1979);
eq([p.title, p.year, p.resolution, p.sources, p.codecs, p.audios],
   ['All That Jazz', 1979, '1080p', ['BluRay REMUX'], ['H.264'], ['DTS-HD MA 3.0']], 'AVC + DTS-HD.MA.3.0');

p = parseFileName('Japan.2002.Criterion.BluRay.Remux.1080p.AVC.DTS-HD.MA.2.0 BluRay REMUX', 2002);
eq([p.title, p.year, p.resolution, p.sources, p.labels, p.codecs, p.audios],
   ['Japan', 2002, '1080p', ['BluRay REMUX'], ['CRITERION'], ['H.264'], ['DTS-HD MA 2.0']], 'Criterion + double mention REMUX');

p = parseFileName('La vie de bohème (1992) 384p', 1992);
eq([p.title, p.year, p.resolution], ['La vie de bohème', 1992, '384p'], 'accents + basse résolution');

p = parseFileName('Silent.Light.2007.1080p.AMZN.WEB-DL.DD2.0.x264', 2007);
eq([p.title, p.resolution, p.sources, p.labels, p.audios, p.codecs],
   ['Silent Light', '1080p', ['WEB-DL'], ['AMZN'], ['DD2.0'], ['x264']], 'WEB-DL DD2.0 x264');

p = parseFileName('Tropical.Fish.1995.1080p.BluRay.REMUX.MPEG-2.FLAC.2.0', 1995);
eq([p.title, p.codecs, p.audios], ['Tropical Fish', ['MPEG-2'], ['FLAC 2.0']], 'MPEG-2 + FLAC 2.0');

p = parseFileName('Seven Samurai (1954) 2160p', 1954);
eq([p.title, p.year, p.resolution], ['Seven Samurai', 1954, '2160p'], '2160p');

p = parseFileName('Ikiru (1952) 2160p\n', 1952);
eq([p.title, p.year, p.resolution], ['Ikiru', 1952, '2160p'], 'retour chariot final nettoyé');

p = parseFileName('Movie.Name.2020.1080p.WEB-DL.DDP5.1.H.265-GROUP', 2020);
eq([p.title, p.group, p.resolution], ['Movie Name', 'GROUP', '1080p'], 'groupe scene en suffixe -GROUP');

p = parseFileName('The Addams Family (1991)', 1991);
eq([p.title, p.audios], ['The Addams Family', []], 'pas de faux positif audio sur "Addams"');

// --- rowsToSheet : structure réelle (ligne notice + en-tête + données + colonne extra) ---
const csv = [
  '"IMPORTANT: Archive.org is NOT a streaming platform.",,,,,,',
  'Film Name,Director,Year,Size (GB),EN Subs?,Archive.org Link,Codec note',
  'Ran (1985) 2160p,Akira Kurosawa,1985,59.89,yes,https://archive.org/details/ran-1985-4k,4K restoration',
  'Ran (1985) BluRay REMUX,Akira Kurosawa,1985,32.86,yes,https://archive.org/details/ran-1985-kurosawa,',
  'The Last Boat (1990),Béla Tarr,1990,0.2,not needed,https://archive.org/details/utolso-hajo,',
  ',,,,,,'
].join('\r\n');
const sheet = rowsToSheet(parseCSV(csv));
eq(sheet.notice.startsWith('IMPORTANT'), true, 'notice extraite');
eq(sheet.records.length, 3, 'ligne vide ignorée');
eq(sheet.records[0].extras, [{ label: 'Codec note', value: '4K restoration' }], 'colonne supplémentaire détectée');
eq(sheet.records[2].subs, 'not needed', 'subs normalisé');
eq(sheet.records[0].size, 59.89, 'taille parsée');

// --- buildMovies : regroupement des versions + données TMDB simulées ---
const detailsCache = {
  123: {
    id: 123, title: 'Ran', original_title: 'Ran', overview: 'Le roi se déchire son royaume.',
    poster_path: '/x.jpg', backdrop_path: '/y.jpg', release_date: '1985-06-01',
    vote_average: 8.1, vote_count: 900, popularity: 40, runtime: 135,
    genres: [{ name: 'Drame' }, { name: 'Guerre' }], original_language: 'ja',
    production_countries: [{ name: 'Japon' }], spoken_languages: [{ name: 'Japonais', iso_639_1: 'ja' }],
    credits: { cast: [{ name: 'Tatsuya Nakadai' }], crew: [{ name: 'Akira Kurosawa', job: 'Director' }] }
  }
};
const matchCache = {};
matchCache[recKey(sheet.records[0])] = 123;
matchCache[recKey(sheet.records[1])] = 123;
const movies = buildMovies(sheet.records, matchCache, detailsCache);
eq(movies.length, 2, '2 films groupés (Ran x2 versions + Last Boat)');
const ran = movies.find(m => m.tmdbId === 123);
eq([ran.title, ran.year, ran.files.length, ran.sizeTotal.toFixed(2), ran.rating, ran.runtime], ['Ran', 1985, 2, '92.75', 8.1, 135], 'fiche TMDB hydratée + 2 fichiers groupés');
eq(ran.genres, ['Drame', 'Guerre'], 'genres TMDB');
const boat = movies.find(m => !m.tmdbId);
eq([boat.title, boat.year], ['The Last Boat', 1990], 'film non identifié groupé localement');

// --- filtres ---
const fl = freshFilters();
eq(applyFilters(movies, fl).length, 2, 'sans filtre tout passe');
fl.q = 'kurosawa';
eq(applyFilters(movies, fl).length, 1, 'recherche réalisateur');
fl.q = 'ran-1985-4k';
eq(applyFilters(movies, fl).length, 1, 'recherche dans les noms de fichiers');
fl.q = '';
fl.genres = ['Drame'];
eq(applyFilters(movies, fl).length, 1, 'facette genre');
fl.genres = [];
fl.quality = ['2160p'];
const r2160 = applyFilters(movies, fl);
eq([r2160.length, r2160[0].files.length], [1, 1], 'facette qualité filtre les fichiers, pas seulement les films');
fl.quality = [];
fl.subs = 'no';
eq(applyFilters(movies, fl).map(r => r.movie.title), ['The Last Boat'], 'filtre sous-titres EN = non');
fl.subs = 'all';
fl.yearMin = 1986;
eq(applyFilters(movies, fl).map(r => r.movie.title), ['The Last Boat'], 'année min exclut Ran (1985)');
fl.yearMin = null;
fl.dupes = true;
eq(applyFilters(movies, fl).length, 1, 'doublons uniquement');
fl.dupes = false;
fl.tmdb = 'unmatched';
eq(applyFilters(movies, fl).map(r => r.movie.title), ['The Last Boat'], 'statut TMDB non identifié');

// --- facettes ---
const fac = computeFacets(movies, freshFilters());
eq(fac.quality.get('2160p'), 1, 'compteur facette qualité 2160p');
eq(fac.quality.get('BluRay REMUX'), 1, 'compteur facette source REMUX');
eq(fac.directors.get('Akira Kurosawa'), 1, 'compteur facette réalisateur');
eq(fac.countries.get('Japon'), 1, 'compteur facette pays');
eq(fac.countries.get('JA'), 1, 'compteur facette langue orig.');

// --- tri ---
const sorted = sortResults(applyFilters(movies, freshFilters()), 'size', -1);
eq(sorted[0].movie.title, 'Ran', 'tri taille décroissante');

// --- CSV export ---
const csvOut = toCSV(applyFilters(movies, freshFilters()));
eq(csvOut.charCodeAt(0), 0xFEFF, 'export CSV avec BOM');
eq(csvOut.includes('"Ran (1985) 2160p"') || csvOut.includes('Ran (1985) 2160p'), true, 'export contient les fichiers');
eq((csvOut.match(/ran-1985-4k/g) || []).length, 1, 'lien archive.org exporté');

// --- estimateBitrate ---
eq(estimateBitrate(59.89, 135) > 60 && estimateBitrate(59.89, 135) < 62, true, 'débit estimé ~59.89Go/135min ≈ 60.7 Mb/s');
eq(estimateBitrate(null, 100), null, 'pas de débit sans taille');

console.log(failures === 0 ? '\nALL TESTS PASSED' : '\n' + failures + ' TEST(S) FAILED');
process.exit(failures === 0 ? 0 : 1);
