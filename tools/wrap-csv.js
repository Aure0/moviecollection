const fs = require('fs');
const path = require('path');
const csvPath = path.join(__dirname, '..', 'data', 'films.csv');
const csv = fs.readFileSync(csvPath, 'utf8');
const meta = {
  generatedAt: new Date().toISOString(),
  source: 'https://docs.google.com/spreadsheets/d/1feZ2FLcP7QGUhzy6pgrwyhSBDViXHk5h/edit',
  csvBytes: Buffer.byteLength(csv, 'utf8')
};
const out = 'window.__FILMS_CSV__ = ' + JSON.stringify(csv) + ';\n' +
  'window.__FILMS_META__ = ' + JSON.stringify(meta) + ';\n';
fs.writeFileSync(path.join(__dirname, '..', 'data', 'films.js'), out);
console.log('data/films.js:', out.length, 'bytes (csv:', meta.csvBytes, 'bytes)');
