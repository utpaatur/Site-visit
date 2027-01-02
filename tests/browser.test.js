// The app in a real browser at iPhone size. Uses WebKit, the engine of Safari, when it is installed.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, devices, webkit } from 'playwright';
import { expect } from 'playwright/test';
import { startServer } from './server.js';

const oldVisit = JSON.parse(readFileSync(new URL('saved-visit-0.1.0.json', import.meta.url), 'utf8'));
let browser;

before(async () => {
  browser = await webkit.launch().catch(() => chromium.launch());
  console.log(`Browser: ${browser.browserType().name()} ${browser.version()}`);
});
after(() => browser.close());

// Opens the app with its own server and its own empty storage, and waits until it works offline.
async function openApp(t, { device = 'iPhone 14', replace } = {}) {
  const server = await startServer(replace);
  const context = await browser.newContext(devices[device]);
  context.setDefaultTimeout(10000);
  t.after(async () => { await context.close(); await server.stop(); });
  const requests = [];
  context.on('request', (request) => requests.push(request.url()));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(server.url);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  return { server, page, requests, errors };
}

const tap = (page, name) => page.getByRole('button', { name, exact: true }).tap();
const question = (page) => page.getByRole('heading', { level: 1 });
const given = (page) => page.locator('.given');
const progress = (page) => page.locator('header p span');

async function newVisit(page, { full = false, addon = false } = {}) {
  await tap(page, 'New visit');
  await page.getByLabel('Site name').fill('Hotel Example');
  await page.getByLabel('City').fill('Sampletown');
  await page.getByLabel('District').fill('Old Harbour');
  if (full) await tap(page, 'Full');
  if (addon) await page.getByLabel('Add-on: Air threat').check();
  await tap(page, 'Start checklist');
  await question(page).waitFor();
}

const savedVisits = (page) => page.evaluate(() => new Promise((resolve) => {
  indexedDB.open('site-visit').onsuccess = (e) => {
    e.target.result.transaction('visits').objectStore('visits').getAll().onsuccess = (r) => resolve(r.target.result);
  };
}));

describe('app', { concurrency: 4 }, () => {
  test('five answers survive offline and a reload, and Quick to Full keeps them', async (t) => {
    const { server, page, requests, errors } = await openApp(t);
    await newVisit(page);

    await page.getByLabel('Answer').fill('Government office, 200 m');
    await tap(page, 'Next');
    await tap(page, 'Yes');
    await tap(page, 'Next');
    await page.getByLabel('Answer in m').fill('45');
    await tap(page, 'Next');
    await page.getByLabel('Answer in entrances').fill('2');
    await page.getByLabel('How do you know?').selectOption('other');
    await page.getByLabel('Two people in different roles said the same').check();
    await tap(page, 'Next');
    await tap(page, 'Partly');
    await page.getByLabel('Detail').fill('Only in the evening');
    await page.getByLabel('Private note').fill('Made-up note');
    await tap(page, 'Add another answer');
    await tap(page, 'No');
    await page.getByLabel('How do you know?').selectOption('staff');

    const check = async (total) => {
      await expect(progress(page)).toHaveText(`5 of ${total}`);
      await expect(given(page).getByRole('button')).toHaveText(['1: Partly · Saw it · A2', '2: No · Responsible staff · B3']);
      await expect(page.getByLabel('Detail')).toHaveValue('Only in the evening');
      await expect(page.getByLabel('Private note')).toHaveValue('Made-up note');
      await tap(page, 'Back');
      await expect(given(page)).toHaveText('2 entrances · Other staff · C2');
      await tap(page, 'Overview');
      await expect(page.locator('.missing')).toHaveCount(total - 5);
      for (const part of [`5 of ${total} answered. ${total - 5} not checked.`,
        'Government office, 200 m · Saw it · A2', 'Yes · Saw it · A2', '45 m · Saw it · A2']) {
        await expect(page.locator('main')).toContainText(part);
      }
    };

    await expect(given(page)).toContainText('B3');

    // Offline: the server is gone, so nothing but the phone itself can answer.
    // (Playwright's own offline switch stops WebKit before it asks the service worker.)
    await server.stop();
    await page.reload();
    await check(21);

    await tap(page, 'Change visit');
    await tap(page, 'Full');
    await tap(page, 'Done');
    await page.getByRole('button', { name: /^Bag or ID check/ }).tap();
    await check(52);

    // A cold start from the start screen, still offline.
    await page.goto(server.url);
    const row = page.getByRole('button', { name: /Hotel Example/ });
    await expect(row).toContainText('Full · 5 of 52');

    const [saved] = await savedVisits(page);
    for (const answers of Object.values(saved.answers)) {
      for (const answer of answers) assert.ok(Date.parse(answer.time) > 0, 'an answer has no time');
    }
    assert.deepEqual(errors, []);
    assert.ok(requests.length > 5);
    for (const url of requests) assert.ok(url.startsWith(server.url), `request to another place: ${url}`);
  });

  test('requests to other hosts are blocked', async (t) => {
    const { page } = await openApp(t);
    const blocked = page.evaluate(() => new Promise((resolve) => {
      document.addEventListener('securitypolicyviolation', (e) => resolve(e.blockedURI));
      fetch('http://example.com/').catch(() => {});
    }));
    assert.match(await blocked, /example\.com/);
  });

  test('asks for persistent storage at the first save, once', async (t) => {
    const { page } = await openApp(t);
    await page.evaluate(() => {
      window.asked = 0;
      navigator.storage.persist = async () => { window.asked += 1; return true; };
    });
    const asked = () => page.evaluate(() => window.asked);
    await tap(page, 'New visit');
    assert.equal(await asked(), 0);
    await tap(page, 'Start checklist');
    await page.getByLabel('Answer').fill('Nothing nearby');
    assert.equal(await asked(), 1);
  });

  test('an unanswered item is "Not checked", and a wrong tap can be taken back', async (t) => {
    const { page } = await openApp(t);
    await newVisit(page);
    await tap(page, 'Next');
    await expect(page.locator('.answer button')).toHaveCount(4);
    await expect(given(page)).toHaveText('Not checked');
    await expect(page.locator('.answer [aria-pressed="true"]')).toHaveCount(0);
    await tap(page, 'No');
    await expect(given(page)).toHaveText('No · Saw it · A2');
    await tap(page, 'Remove this answer');
    await tap(page, 'Remove');
    await expect(given(page)).toHaveText('Not checked');
    await tap(page, 'Next');
    await page.getByLabel('Answer in m').fill('1,500');
    await expect(page.getByText('Not saved. Use a plain number')).toBeVisible();
    await expect(progress(page)).toHaveText('0 of 21');
  });

  test('the overview shows every detail, also without an answer, and no private note', async (t) => {
    const { page } = await openApp(t);
    await newVisit(page);
    await expect(page.locator('.answer')).toContainText('No names, phone numbers or room numbers');
    await page.getByLabel('Answer').fill('Nothing nearby');
    await page.getByLabel('Detail').fill('Walked around the block');
    await page.getByLabel('Private note').fill('Made-up secret one');
    await tap(page, 'Next');
    await expect(question(page)).toHaveText(/^Something stops/);
    await page.getByLabel('Detail').fill('Low wall, gap on the left');
    await page.getByLabel('Private note').fill('Made-up secret two');
    await expect(given(page)).toHaveText('Not checked');
    await tap(page, 'Next');
    await page.getByLabel('Answer in m').fill('45');
    await page.getByLabel('Detail').fill('Paced out');
    await tap(page, 'Add another answer');
    await expect(page.getByLabel('Detail')).toHaveValue('');
    await page.getByLabel('Detail').fill('The guard was not sure');
    await tap(page, 'Overview');

    const lines = (row) => page.locator('.rows li').nth(row).locator('span, strong');
    await expect(lines(0)).toHaveText([/^Sites nearby/, 'Nothing nearby · Saw it · A2', 'Walked around the block']);
    await expect(lines(1)).toHaveText([/^Something stops/, 'Not checked', 'Detail written, no answer chosen', 'Low wall, gap on the left']);
    await expect(lines(2)).toHaveText([/^Distance from/, '45 m · Saw it · A2', 'Paced out',
      'Detail written, no answer chosen', 'The guard was not sure']);
    await expect(lines(3)).toHaveText([/^Public entrances/, 'Not checked']);
    await expect(page.locator('main')).toContainText('2 of 21 answered. 19 not checked.');
    await expect(page.locator('body')).not.toContainText('Made-up secret');
  });

  test('the section list jumps to the first item not checked', async (t) => {
    const { page } = await openApp(t);
    await newVisit(page, { addon: true });
    await tap(page, 'Sections');
    await page.getByRole('button', { name: /^Fire/ }).tap();
    await expect(question(page)).toHaveText(/^Two separate stairways/);
    await tap(page, 'Yes');
    await tap(page, 'Sections');
    await page.getByRole('button', { name: /^Fire/ }).tap();
    await expect(question(page)).toHaveText(/^One stairway walked/);
    await expect(progress(page)).toHaveText('1 of 25');
  });

  test('deleting a visit takes two taps, and a double tap by mistake does not do it', async (t) => {
    const { page } = await openApp(t);
    await newVisit(page);
    await tap(page, 'Overview');
    await tap(page, 'Delete visit');
    await expect(page.getByText('it cannot be undone')).toBeVisible();
    await tap(page, 'Keep');
    const atOnce = await page.evaluate(() => {
      const byText = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent === text);
      byText('Delete visit').click();
      const { disabled } = byText('Delete for good');
      byText('Keep').click();
      return disabled;
    });
    assert.ok(atOnce);
    assert.equal((await savedVisits(page)).length, 1);
    await tap(page, 'Delete visit');
    await tap(page, 'Delete for good');
    await expect(page.getByText('No saved visits yet.')).toBeVisible();
    assert.equal((await savedVisits(page)).length, 0);
  });

  test('a new version is used at the next start, and a visit saved by 0.1.0 still opens', async (t) => {
    const { server, page } = await openApp(t);
    await page.evaluate((visit) => new Promise((resolve) => {
      indexedDB.open('site-visit').onsuccess = (e) => {
        e.target.result.transaction('visits', 'readwrite').objectStore('visits').put(visit).onsuccess = resolve;
      };
    }), oldVisit);
    server.replace['version.js'] = "self.APP_VERSION = '9.9.9';";
    await page.goto('about:blank');
    await page.goto(server.url);
    await expect(page.getByText('Version 9.9.9')).toBeVisible();
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(['site-visit-9.9.9']);
    assert.deepEqual(await savedVisits(page), [oldVisit]);

    await page.getByRole('button', { name: /Full · Air threat · 3 of 62/ }).tap();
    await tap(page, 'Overview');
    for (const part of ['45 m · Saw it · A2', 'Partly · Saw it · A2', 'Yes · Responsible staff · B2',
      'Loudspeaker, in English · Responsible staff · B3']) await expect(page.locator('main')).toContainText(part);
  });

  test('a new site type needs no change to the code', async (t) => {
    const item = { depth: 'quick', how: 'see', type: 'yn', sources: ['OWN'] };
    const { server, page } = await openApp(t, { replace: {
      'checklists/index.json': '["hotel.json", "example.json"]',
      'checklists/example.json': JSON.stringify({
        type: 'example', name: 'Example', version: 'example v1', addons: [], sources: { OWN: { name: 'Own practice' } },
        sections: [{ name: 'Only section', items: [
          { ...item, id: 'X-1', text: 'Old item', retired: true }, { ...item, id: 'X-2', text: 'First item' },
        ] }],
      }),
    } });
    await server.stop();
    await page.reload();
    await tap(page, 'New visit');
    await tap(page, 'Example');
    await expect(page.getByLabel(/^Add-on/)).toHaveCount(0);
    await tap(page, 'Start checklist');
    await expect(question(page)).toHaveText('First item');
    await expect(progress(page)).toHaveText('0 of 1');
  });

  for (const device of ['iPhone SE', 'iPhone 14']) {
    test(`every screen fits one hand on ${device}`, async (t) => {
      const { page } = await openApp(t, { device });
      const faults = [];
      const look = async (screen) => faults.push(...await page.evaluate((name) => {
        const found = [];
        const say = (node, what) => found.push(`${name}: "${node.textContent.slice(0, 40)}" ${what}`);
        if (document.documentElement.scrollWidth > innerWidth) found.push(`${name}: wider than the screen`);
        for (const node of document.querySelectorAll('body *')) {
          const box = node.getBoundingClientRect();
          if (!box.height) continue;
          if (parseFloat(getComputedStyle(node).fontSize) < 17) say(node, 'is smaller than 17 px');
          if (node.matches('button, select, textarea, input[type=text], .tick') && box.height < 48) say(node, 'is lower than 48 px');
          if (node.matches('.answer button, .answer input, .answer textarea') && box.top < innerHeight / 2) say(node, 'is in the upper half');
        }
        return found;
      }, screen));

      await look('start');
      await tap(page, 'New visit');
      await look('new visit');
      await tap(page, '‹ Visits');
      await newVisit(page, { full: true, addon: true });
      const label = page.locator('.question .hint').first();
      const seen = [];
      while (seen.length < 62) {
        if (seen.length) {
          await tap(page, 'Next');
          await expect(label).not.toHaveText(seen.at(-1));
        }
        seen.push(await label.textContent());
        await look(seen.at(-1));
      }
      assert.equal(new Set(seen).size, 62, 'an item came twice');
      await page.locator('nav').getByRole('button', { name: 'Overview' }).tap();
      await expect(page.locator('.missing')).toHaveCount(62);
      await look('overview');
      assert.deepEqual(faults, []);
    });
  }
});
