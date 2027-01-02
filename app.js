import {
  YN, HOW, isStaff, grade, newAnswer, isAnswered, valueText, sectionsFor, countAnswered, parseNumber,
} from './logic.js';
import { allVisits, saveVisit, deleteVisit } from './store.js';

const DEPTH = { quick: 'Quick', full: 'Full' };
const METHOD = { see: 'See', measure: 'Measure', test: 'Test', ask: 'Ask', document: 'Document' };
const NOT_CHECKED = 'Not checked';
const NO_NAMES = 'No names, phone numbers or room numbers';

const checklists = {};
const visits = new Map();

// ---------- Small helpers ----------

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat(Infinity).filter((child) => child !== null));
  return node;
}

const button = (label, onclick, className = '') => el('button', { type: 'button', onclick, className }, label);

function go(hash, replace = false) {
  if (replace) location.replace(`#${hash}`);
  else location.hash = hash;
}

function show(...nodes) {
  document.getElementById('app').replaceChildren(...nodes);
  scrollTo(0, 0);
  document.querySelector('h1').focus({ preventScroll: true });
}

function problem(text) {
  const box = document.getElementById('problem');
  box.textContent = text;
  box.hidden = !text;
}

function save(visit) {
  saveVisit(visit).then(
    () => problem(''),
    () => problem('Not saved. Your last change is not stored on this phone. Tap an answer to try again.'),
  );
}

const heading = (text) => el('h1', { tabIndex: -1 }, text);
const siteName = (visit) => visit.site || 'Unnamed site';
const progressText = (visit, items) => `${countAnswered(visit, items)} of ${items.length}`;
const itemsFor = (visit) => sectionsFor(checklists[visit.type], visit).flatMap((section) => section.items);

// A group of buttons where one is chosen.
function choices(label, options, current, onpick, className = '') {
  const group = el('div', { role: 'group', 'aria-label': label, className: `choices ${className}` });
  const mark = (chosen) => {
    for (const b of group.children) b.setAttribute('aria-pressed', b.value === chosen);
  };
  for (const [value, text] of Object.entries(options)) {
    const b = button(text, () => { mark(value); onpick(value); });
    b.value = value;
    group.append(b);
  }
  mark(current);
  return group;
}

const tick = (label, checked, onpick) => el('label', { className: 'tick' },
  el('input', { type: 'checkbox', checked, onchange: (e) => onpick(e.target.checked) }), label);

const field = (label, hint, input) => el('label', { className: 'field' },
  el('span', { className: 'label' }, label), hint ? el('span', { className: 'hint' }, hint) : null, input);

const textBox = (value, oninput) => el('textarea', {
  rows: 2, value, autocomplete: 'off', oninput: (e) => oninput(e.target.value.trim()),
});

// A button that asks once more, with a warning, before it acts. The second button
// wakes up after a moment, so that a double tap by mistake does nothing.
function twoTaps(label, warning, confirmLabel, action) {
  const box = el('div', { className: 'two-taps' });
  const ask = button(label, () => {
    const confirm = button(confirmLabel, action, 'danger');
    confirm.disabled = true;
    setTimeout(() => { confirm.disabled = false; }, 700);
    box.replaceChildren(
      el('p', { role: 'alert' }, warning),
      el('div', { className: 'choices' }, button('Keep', () => box.replaceChildren(ask)), confirm),
    );
    box.scrollIntoView({ block: 'nearest' });
  }, 'danger-text');
  box.append(ask);
  return box;
}

// ---------- 1. Start ----------

function startScreen() {
  const saved = [...visits.values()].sort((a, b) => b.created.localeCompare(a.created));
  show(
    el('main', {},
      heading('Site visit'),
      el('p', { className: 'hint' }, 'Safety check of accommodation for travelling staff. Data stays on this phone.'),
      saved.length ? el('ul', { className: 'rows' }, saved.map(visitRow)) : el('p', {}, 'No saved visits yet.'),
      el('p', { className: 'hint version' }, `Version ${self.APP_VERSION}`)),
    el('nav', {}, button('New visit', () => go('new'), 'primary')),
  );
}

function visitRow(visit) {
  const checklist = checklists[visit.type];
  const addons = checklist.addons.filter((a) => visit.addons.includes(a.id)).map((a) => a.name);
  return el('li', {}, button([
    el('strong', {}, siteName(visit)),
    el('span', { className: 'hint' }, [visit.city, visit.district].filter(Boolean).join(', ')),
    el('span', {}, [DEPTH[visit.depth], ...addons, progressText(visit, itemsFor(visit))].join(' · ')),
  ], () => go(`visit/${visit.id}/item`), 'row'));
}

// ---------- 2. New visit, and the same fields when they are changed later ----------

function newVisitScreen() {
  const type = Object.keys(checklists)[0];
  const visit = {
    id: crypto.randomUUID(), type, checklist: checklists[type].version, created: new Date().toISOString(),
    site: '', city: '', district: '', depth: 'quick', addons: [], answers: {}, notes: {},
  };
  detailsScreen('New visit', visit, () => {}, 'Start checklist', () => {
    visits.set(visit.id, visit);
    save(visit);
    go(`visit/${visit.id}/item`, true);
  });
}

const editVisitScreen = (visit) =>
  detailsScreen('Change visit', visit, () => save(visit), 'Done', () => go(`visit/${visit.id}/overview`, true));

function detailsScreen(title, visit, changed, doneLabel, done) {
  const name = (key, label) => field(label, '', el('input', {
    type: 'text', value: visit[key], autocomplete: 'off', autocapitalize: 'words',
    oninput: (e) => { visit[key] = e.target.value.trim(); changed(); },
  }));
  const addons = el('div');
  const showAddons = () => addons.replaceChildren(...checklists[visit.type].addons.map((addon) =>
    tick(`Add-on: ${addon.name}`, visit.addons.includes(addon.id), (on) => {
      visit.addons = visit.addons.filter((id) => id !== addon.id).concat(on ? addon.id : []);
      changed();
    })));
  showAddons();

  // The type is fixed once the visit exists, and is only asked for when there is more than one.
  const types = Object.fromEntries(Object.entries(checklists).map(([type, file]) => [type, file.name]));
  const pickType = visits.has(visit.id) || Object.keys(types).length < 2 ? null : [
    el('p', { className: 'label' }, 'Type'),
    choices('Type', types, visit.type, (type) => {
      Object.assign(visit, { type, checklist: checklists[type].version, addons: [] });
      showAddons();
    }),
  ];

  show(
    topBar(),
    el('main', {},
      heading(title), pickType,
      name('site', 'Site name'), name('city', 'City'), name('district', 'District'),
      el('p', { className: 'label' }, 'Depth'),
      choices('Depth', DEPTH, visit.depth, (depth) => { visit.depth = depth; changed(); }),
      addons,
      el('p', { className: 'hint' }, 'All of this can be changed later. No answer is lost.')),
    el('nav', {}, button(doneLabel, done, 'primary')),
  );
}

const answerLine = (item, answer) => `${valueText(item, answer)} · ${HOW[answer.how]} · ${grade(answer)}`;

const howLabel = (how) => (how === 'staff' ? `${HOW.staff} (manager, security, engineer)` : HOW[how]);

const topBar = (...more) => el('header', {}, button('‹ Visits', () => go('')), ...more);

// ---------- 3. Checklist, one item at a time ----------

function itemScreen(visit, itemId, active = 0) {
  const sections = sectionsFor(checklists[visit.type], visit);
  const items = sections.flatMap((section) => section.items);
  const item = items.find((i) => i.id === itemId);
  const index = items.indexOf(item);
  const section = sections.find((s) => s.items.includes(item));
  const open = (i) => go(`visit/${visit.id}/item/${i.id}`, true);

  const answers = visit.answers[item.id] ?? [];
  const answer = answers[active] ?? newAnswer(item);

  const change = (patch) => {
    Object.assign(answer, patch);
    if ('value' in patch) answer.time = new Date().toISOString();
    if (!isStaff(answer.how)) answer.two = false;
    if (!answers.includes(answer)) answers.push(answer);
    visit.answers[item.id] = answers;
    save(visit);
    update();
  };

  const progress = el('span');
  const given = el('div', { className: 'given' });
  const howText = el('span', { 'aria-hidden': true });
  const two = tick('Two people in different roles said the same', answer.two, (on) => change({ two: on }));
  const more = el('div', { className: 'choices' },
    button('Add another answer', () => itemScreen(visit, item.id, answers.length)));
  const remove = twoTaps('Remove this answer', 'This removes the answer and its detail.', 'Remove', () => {
    answers.splice(active, 1);
    if (!answers.length) delete visit.answers[item.id];
    save(visit);
    itemScreen(visit, item.id);
  });

  function update() {
    progress.textContent = progressText(visit, items);
    const all = answers.includes(answer) ? answers : [...answers, answer];
    const line = (a) => (a.value === null ? NOT_CHECKED : answerLine(item, a));
    given.replaceChildren(...(all.length === 1
      ? [el('p', { className: 'hint' }, line(answer))]
      : all.map((a, i) => el('button', {
        type: 'button', 'aria-pressed': a === answer, onclick: () => itemScreen(visit, item.id, i),
      }, `${i + 1}: ${line(a)}`))));
    howText.textContent = howLabel(answer.how);
    two.hidden = !isStaff(answer.how);
    two.firstChild.checked = answer.two;
    more.hidden = all.some((a) => a.value === null);
    remove.hidden = !answers.includes(answer);
  }
  update();

  const how = el('select', { onchange: (e) => change({ how: e.target.value }) },
    Object.keys(HOW).map((value) => el('option', { value }, howLabel(value))));
  how.value = answer.how;

  show(
    topBar(
      el('p', {}, el('strong', {}, siteName(visit)), progress),
      button('Overview', () => go(`visit/${visit.id}/overview`))),
    el('main', { className: 'item' },
      el('div', { className: 'question' },
        el('p', { className: 'hint' }, `${section.name} · ${METHOD[item.how]} · ${item.id}`),
        heading(item.text),
        given),
      valueInput(item, answer, change),
      field('How do you know?', '', el('span', { className: 'select' }, howText, how)),
      two,
      field('Detail', NO_NAMES,
        textBox(answer.detail, (detail) => change({ detail }))),
      more, remove,
      el('div', { className: 'private' }, field('Private note', 'Stays on this phone',
        textBox(visit.notes[item.id] ?? '', (note) => {
          if (note) visit.notes[item.id] = note;
          else delete visit.notes[item.id];
          save(visit);
        })))),
    el('nav', {},
      el('button', { type: 'button', disabled: index === 0, onclick: () => open(items[index - 1]) }, 'Back'),
      button('Sections', () => jumpList(visit, sections, open)),
      item === items.at(-1)
        ? button('Overview', () => go(`visit/${visit.id}/overview`), 'primary')
        : button('Next', () => open(items[index + 1]), 'primary')),
  );
}

function valueInput(item, answer, change) {
  if (item.type === 'yn') return choices('Answer', YN, answer.value, (value) => change({ value }), 'answer');
  if (item.type === 'text') {
    return el('div', { className: 'answer' },
      field('Answer', NO_NAMES, textBox(answer.value ?? '', (text) => change({ value: text || null }))));
  }
  const wrong = el('p', { role: 'alert', hidden: true }, 'Not saved. Use a plain number, such as 1500 or 2.5');
  return el('div', { className: 'answer' },
    field(`Answer in ${item.unit}`, '', el('input', {
      type: 'text', inputMode: 'decimal', autocomplete: 'off', value: answer.value ?? '',
      oninput: (e) => {
        const value = parseNumber(e.target.value);
        wrong.hidden = value !== null || !e.target.value.trim();
        change({ value });
      },
    })), wrong);
}

const firstMissing = (visit, items) => items.find((item) => !isAnswered(visit, item)) ?? items[0];

function jumpList(visit, sections, open) {
  const close = () => dialog.remove();
  const dialog = el('dialog', { onclose: close, 'aria-label': 'Sections' },
    sections.map(({ name, items }) => button(
      [el('span', {}, name), el('span', {}, progressText(visit, items))],
      () => { close(); open(firstMissing(visit, items)); }, 'jump')),
    button('Close', close, 'primary'));
  document.body.append(dialog);
  dialog.showModal();
}

// ---------- 4. Overview ----------

// One answer and its detail. A detail can stand without an answer. Private notes are not shown.
function overviewLines(item, answer) {
  const detail = answer.detail ? el('span', { className: 'hint detail' }, answer.detail) : null;
  if (answer.value !== null) return [el('strong', {}, answerLine(item, answer)), detail];
  return detail && [el('strong', {}, 'Detail written, no answer chosen'), detail];
}

function overviewScreen(visit) {
  const sections = sectionsFor(checklists[visit.type], visit);
  const items = sections.flatMap((section) => section.items);
  const open = (item) => go(`visit/${visit.id}/item/${item.id}`);
  const missing = items.length - countAnswered(visit, items);
  show(
    topBar(button('Change visit', () => go(`visit/${visit.id}/edit`))),
    el('main', {},
      heading(siteName(visit)),
      el('p', {}, `${progressText(visit, items)} answered. ${missing} not checked.`),
      sections.map((section) => el('section', {},
        el('h2', {}, el('span', {}, section.name), el('span', {}, progressText(visit, section.items))),
        el('ul', { className: 'rows' }, section.items.map((item) => el('li', {}, button([
          el('span', {}, item.text),
          isAnswered(visit, item) ? null : el('span', { className: 'missing' }, NOT_CHECKED),
          (visit.answers[item.id] ?? []).map((a) => overviewLines(item, a)),
        ], () => open(item), 'row')))))),
      twoTaps('Delete visit',
        'This deletes the visit, all its answers and all its notes from this phone. There is no copy, and it cannot be undone.',
        'Delete for good', async () => {
          try {
            await deleteVisit(visit.id);
            visits.delete(visit.id);
            go('');
          } catch {
            problem('The visit was not deleted. Try again.');
          }
        })),
    el('nav', {}, button(missing ? 'Go to next not checked' : 'Go to checklist',
      () => open(firstMissing(visit, items)), 'primary')),
  );
}

// ---------- Start the app ----------

function route() {
  document.querySelector('dialog')?.remove();
  const [name, id, screen, itemId] = location.hash.slice(1).split('/');
  const visit = visits.get(id);
  if (name === 'new') return newVisitScreen();
  if (name !== 'visit' || !visit) return startScreen();
  if (screen === 'overview') return overviewScreen(visit);
  if (screen === 'edit') return editVisitScreen(visit);
  const items = itemsFor(visit);
  return itemScreen(visit, (items.find((i) => i.id === itemId) ?? firstMissing(visit, items)).id);
}

async function getJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

function keepUpToDate() {
  if (!('serviceWorker' in navigator)) return;
  // A new version is ready: use it at once on the start screen, otherwise at the next start.
  const updating = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating && !location.hash.slice(1)) location.reload();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}

try {
  const files = await getJson('checklists/index.json');
  for (const list of await Promise.all(files.map((file) => getJson(`checklists/${file}`)))) checklists[list.type] = list;
  for (const visit of await allVisits()) visits.set(visit.id, visit);
  addEventListener('hashchange', route);
  route();
} catch {
  problem('The app could not open. Nothing has been deleted. Close it and open it again.');
}
keepUpToDate();
