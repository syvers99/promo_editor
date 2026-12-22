import test from 'node:test';
import assert from 'node:assert/strict';
import type { SectionLayout } from '../layoutView.ts';
import { filterPromoSections } from '../paramsFilter.ts';

const SECTIONS: SectionLayout<string>[] = [
  { id: 'main', title: 'Основное', keys: ['type', 'name'] },
  { id: 'dates', title: 'Даты и расписание', keys: ['start_datetime', 'end_datetime'] },
  { id: 'custom-empty', title: 'Пустой раздел', keys: [] },
];

const LABELS: Record<string, string> = {
  type: 'Тип акции',
  name: 'Название',
  start_datetime: 'Дата начала',
  end_datetime: 'Дата окончания',
};

const HINTS: Record<string, string> = {
  type: 'Код категории промоакции',
  name: 'Публичное наименование',
  start_datetime: 'Момент старта',
  end_datetime: 'Момент завершения',
};

const opts = (overrides: Partial<Parameters<typeof filterPromoSections<string>>[1]> = {}) => ({
  query: '',
  showEmptySections: false,
  layoutEditMode: false,
  labelOf: (k: string) => LABELS[k] ?? k,
  hintOf: (k: string) => HINTS[k] ?? '',
  ...overrides,
});

test('filterPromoSections: без поиска скрывает пустые разделы вне режима правки', () => {
  const res = filterPromoSections(SECTIONS, opts());
  assert.deepEqual(res.map((s) => s.id), ['main', 'dates']);
});

test('filterPromoSections: при layoutEditMode=true или showEmptySections=true пустые разделы видны', () => {
  assert.deepEqual(
    filterPromoSections(SECTIONS, opts({ layoutEditMode: true })).map((s) => s.id),
    ['main', 'dates', 'custom-empty'],
  );
  assert.deepEqual(
    filterPromoSections(SECTIONS, opts({ showEmptySections: true })).map((s) => s.id),
    ['main', 'dates', 'custom-empty'],
  );
});

test('filterPromoSections: регистронезависимый поиск по label, key и hint', () => {
  assert.deepEqual(filterPromoSections(SECTIONS, opts({ query: 'КАТЕГОРИИ' })), [
    { id: 'main', title: 'Основное', keys: ['type'] },
  ]);
  assert.deepEqual(filterPromoSections(SECTIONS, opts({ query: 'end_date' })), [
    { id: 'dates', title: 'Даты и расписание', keys: ['end_datetime'] },
  ]);
  assert.deepEqual(filterPromoSections(SECTIONS, opts({ query: 'название' })), [
    { id: 'main', title: 'Основное', keys: ['name'] },
  ]);
});

test('filterPromoSections: совпадение по названию раздела показывает все его поля', () => {
  const res = filterPromoSections(SECTIONS, opts({ query: 'даты' }));
  assert.deepEqual(res, [
    { id: 'dates', title: 'Даты и расписание', keys: ['start_datetime', 'end_datetime'] },
  ]);
});
