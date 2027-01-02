import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { grade, newAnswer, parseNumber, sectionsFor } from '../logic.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const hotel = JSON.parse(read('checklists/hotel.json'));
const listed = JSON.parse(read('checklists/index.json'));

test('every checklist file is in the list and is well formed', () => {
  const files = readdirSync(new URL('../checklists/', import.meta.url)).filter((f) => f !== 'index.json');
  assert.deepEqual([...listed].sort(), files.sort());
  const ids = [];
  for (const file of listed) {
    const list = JSON.parse(read(`checklists/${file}`));
    for (const section of list.sections) {
      assert.ok(!section.addon || list.addons.some((a) => a.id === section.addon), section.name);
      for (const item of section.items) {
        ids.push(item.id);
        assert.ok(item.text, item.id);
        assert.ok(['quick', 'full'].includes(item.depth), item.id);
        assert.ok(['see', 'measure', 'test', 'ask', 'document'].includes(item.how), item.id);
        assert.ok(['yn', 'num', 'text'].includes(item.type), item.id);
        assert.equal(Boolean(item.unit), item.type === 'num', item.id);
        assert.ok(item.sources.length, item.id);
        for (const source of item.sources) assert.ok(list.sources[source.split(' ')[0]], `${item.id}: ${source}`);
      }
    }
  }
  assert.equal(new Set(ids).size, ids.length, 'an ID is used twice');
});

test('hotel v1 has the agreed number of items', () => {
  assert.equal(hotel.version, 'hotel v1');
  const count = (addon, depth) => hotel.sections.filter((s) => Boolean(s.addon) === addon)
    .flatMap((s) => s.items).filter((i) => !i.retired && (!depth || i.depth === depth)).length;
  assert.deepEqual([count(false), count(false, 'quick')], [52, 21]);
  assert.deepEqual([count(true), count(true, 'quick')], [10, 4]);
});

test('"ask" items come last in every section', () => {
  for (const section of sectionsFor(hotel, { depth: 'full', addons: ['air-threat'], answers: {} })) {
    const asks = section.items.map((item) => item.how === 'ask');
    assert.deepEqual(asks, [...asks].sort(), section.name);
  }
});

test('grades', () => {
  for (const [how, two, expected] of [
    ['saw', false, 'A2'],
    ['part', false, 'A3'],
    ['staff', false, 'B3'],
    ['staff', true, 'B2'],
    ['other', false, 'C3'],
    ['other', true, 'C2'],
    ['document', false, 'B2'],
  ]) assert.equal(grade({ how, two }), expected, `${how} ${two}`);
});

test('"How do you know?" is preselected from the item', () => {
  const preselected = (how) => newAnswer({ how }).how;
  assert.deepEqual(['see', 'measure', 'test', 'ask', 'document'].map(preselected),
    ['saw', 'saw', 'saw', 'staff', 'document']);
});

test('numbers', () => {
  for (const [text, value] of [['30', 30], ['2.5', 2.5], ['2,5', 2.5], [' 1500 ', 1500], ['0', 0],
    ['1,500', null], ['ten', null], ['', null]]) assert.equal(parseNumber(text), value, text);
});

test('the app code names no site type', () => {
  for (const file of ['index.html', 'app.js', 'logic.js', 'store.js', 'sw.js', 'manifest.webmanifest']) {
    for (const list of listed) assert.ok(!read(file).toLowerCase().includes(list.replace('.json', '')), file);
  }
});

test('version.js is raised when an app file or a checklist has changed', (t) => {
  const git = (...args) => execFileSync('git', args, { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: 'pipe' });
  const works = (...args) => { try { git(...args); return true; } catch { return false; } };
  if (!works('rev-parse', '--verify', 'origin/main^{commit}')) return t.skip('origin/main cannot be read, so there is nothing to compare with');
  if (!works('cat-file', '-e', 'origin/main:version.js')) return t.skip('origin/main has no version.js yet, so there is nothing to compare with');

  // The app files are the ones that sw.js keeps on the phone, and sw.js itself.
  const [, list] = read('sw.js').match(/const FILES = \[(.*?)\]/s);
  const files = [...list.matchAll(/'(.+?)'/g)].map(([, file]) => (file === './' ? 'index.html' : file));
  const changed = git('diff', '--name-only', 'origin/main', '--', ...files, 'sw.js', 'checklists').split('\n').filter(Boolean);
  assert.ok(!changed.length || changed.includes('version.js'), `raise version.js, because these changed: ${changed.join(', ')}`);
});
