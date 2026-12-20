// The Advanced tab keeps the old standalone page's filters: search, has
// size, has audio. Static checks; the table itself is rendered in the popup.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src/extension/popup.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'src/extension/popup.js'), 'utf8');

let pass = 0;
function ok(cond, name) {
  if (cond) { pass++; } else { console.log('FAIL:', name); process.exitCode = 1; }
}

ok(html.includes('id="dlAdvSearch"'), 'advanced search input exists');
ok(html.includes('id="dlAdvHasSize"'), 'has-size filter exists');
ok(html.includes('id="dlAdvHasAudio"'), 'has-audio filter exists');
ok(/data-i18n-ph="filter_ph"/.test(html), 'search placeholder is translated');
ok(/onlyWithSize/.test(js) && /onlyWithAudio/.test(js), 'renderer applies both checkboxes');
ok(/filterText/.test(js) && /\.includes\(filterText\)/.test(js), 'renderer applies the search text');
ok(/advSearchInput\?\.addEventListener\('input'/.test(js), 'search re-renders the table');
ok(/advHasSize\?\.addEventListener\('change'/.test(js), 'size filter re-renders the table');

if (process.exitCode) console.log('FAILED');
else console.log(`ok ${pass} checks`);
