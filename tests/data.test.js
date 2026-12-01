const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
eval(src);

let failures = 0;
function ok(cond, label) {
  if (cond) console.log('ok   - ' + label);
  else { failures++; console.log('FAIL - ' + label); }
}
function eq(actual, expected, label) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) console.log('ok   - ' + label);
  else { failures++; console.log('FAIL - ' + label + '\n  expected: ' + e + '\n  actual:   ' + a); }
}

const csv = fs.readFileSync(path.join(__dirname, '..', 'data', 'films.csv'), 'utf8');
const sheet = rowsToSheet(parseCSV(csv));
ok(sheet.notice.indexOf('IMPORTANT') === 0, 'ligne de notice présente en tête du snapshot');
eq(sheet.records.length, 1737, '1737 lignes de films dans le snapshot');
ok(sheet.records.every(r => r.name || r.link), 'chaque ligne a un nom ou un lien');
ok(sheet.records.every(r => /^https?:\/\//i.test(r.link)), 'chaque lien archive.org est réparé et valide');
ok(sheet.records.every(r => r.year == null || (r.year >= 1900 && r.year <= 2100)), 'années cohérentes');
ok(sheet.records.every(r => r.size == null || r.size > 0), 'tailles cohérentes');

const pf = sheet.records.map(r => parseFileName(r.name, r.year));
ok(pf.filter(p => p.resolution).length > 500, 'résolution parsée sur ' + pf.filter(p => p.resolution).length + ' lignes');
ok(pf.filter(p => p.sources.length).length > 500, 'source parsée sur ' + pf.filter(p => p.sources.length).length + ' lignes');
ok(pf.every(p => p.title.length >= 1), 'titre non vide extrait pour chaque ligne (y compris Z, 8½, 36…)');

const movies = buildMovies(sheet.records, {}, {});
ok(movies.length > 1000 && movies.length < sheet.records.length,
  'regroupement local : ' + movies.length + ' fiches pour ' + sheet.records.length + ' fichiers');
const multi = movies.filter(m => m.files.length > 1);
eq(multi.length, 14, '14 films avec plusieurs versions groupées (paires)');
ok(multi.every(m => m.files.length === 2), 'toutes les paires sont des doublons 2 fichiers');
ok(multi.some(m => norm(m.title) === 'ran'), 'ex. Ran (1985) 2160p + BluRay REMUX groupés');

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'data', 'films.js'), 'utf8'), sandbox);
eq(sandbox.window.__FILMS_CSV__, csv, 'data/films.js embarque exactement le contenu de data/films.csv');
ok(!!(sandbox.window.__FILMS_META__ && sandbox.window.__FILMS_META__.generatedAt), 'métadonnées de génération présentes');
eq(rowsToSheet(parseCSV(sandbox.window.__FILMS_CSV__)).records.length, 1737, 'le CSV embarqué se parse pareil');

console.log(failures === 0 ? '\nALL DATA TESTS PASSED' : '\n' + failures + ' TEST(S) FAILED');
process.exit(failures === 0 ? 0 : 1);
