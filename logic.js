// Rules that need no screen. Nothing here knows any site type.

export const YN = { yes: 'Yes', partly: 'Partly', no: 'No', na: 'Not applicable' };

export const HOW = {
  saw: 'Saw it',
  part: 'Saw part of it',
  staff: 'Responsible staff',
  other: 'Other staff',
  document: 'Shown a document',
};

const HOW_FOR_ITEM = { see: 'saw', measure: 'saw', test: 'saw', ask: 'staff', document: 'document' };

// Admiralty grades: [normal, when two people in different roles said the same].
const GRADES = { saw: ['A2'], part: ['A3'], staff: ['B3', 'B2'], other: ['C3', 'C2'], document: ['B2'] };

export const isStaff = (how) => GRADES[how].length === 2;

export const grade = ({ how, two }) => GRADES[how][two && isStaff(how) ? 1 : 0];

export const newAnswer = (item) => ({ value: null, how: HOW_FOR_ITEM[item.how], two: false, detail: '', time: null });

export const answersTo = (visit, item) => (visit.answers[item.id] ?? []).filter((a) => a.value !== null);

export const isAnswered = (visit, item) => answersTo(visit, item).length > 0;

export function valueText(item, { value }) {
  if (item.type === 'yn') return YN[value];
  return item.type === 'num' ? `${value} ${item.unit}` : value;
}

// The sections and items this visit should show, with "ask" items last in each section.
// A retired item is shown only where it already has an answer.
export function sectionsFor(checklist, visit) {
  return checklist.sections
    .filter((section) => !section.addon || visit.addons.includes(section.addon))
    .map((section) => {
      const items = section.items.filter((item) =>
        (visit.depth === 'full' || item.depth === 'quick') && (!item.retired || isAnswered(visit, item)));
      return {
        name: section.name,
        items: [...items.filter((i) => i.how !== 'ask'), ...items.filter((i) => i.how === 'ask')],
      };
    })
    .filter((section) => section.items.length > 0);
}

export const countAnswered = (visit, items) => items.filter((item) => isAnswered(visit, item)).length;

// "1500", "2.5" and "2,5" are numbers. "1,500" is refused, because it can mean two things.
export function parseNumber(text) {
  return /^\d+([.,]\d{0,2})?$/.test(text.trim()) ? Number(text.trim().replace(',', '.')) : null;
}
