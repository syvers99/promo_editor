import test from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_LABEL_MAX } from '../layoutSchema.ts';
import { CUSTOM_SECTION_PREFIX, defaultLayout, isCustomSection, moveField, normalizeLayout, normalizeTexts, removeSection, sectionTitle } from '../layoutView.ts';

const GROUPS = [
  { id: 'main', title: 'Основное', fields: ['name', 'siWebEnabled'] },
  { id: 'other', title: 'Прочее', fields: ['limits'] },
];

test('defaultLayout: разделы схемы → базовый макет', () => {
  assert.deepEqual(defaultLayout(GROUPS), [
    { id: 'main', title: 'Основное', keys: ['name', 'siWebEnabled'] },
    { id: 'other', title: 'Прочее', keys: ['limits'] },
  ]);
});

test('normalizeLayout: пользовательский раздел сохраняется с порядком, названием и известными ключами', () => {
  const def = defaultLayout(GROUPS);
  const stored = [
    { id: 'main', title: 'Основное', keys: ['name'] },
    { id: `${CUSTOM_SECTION_PREFIX}abc`, title: 'Моё', keys: ['siWebEnabled', 'нет-в-схеме'] },
    { id: 'other', title: 'Прочее', keys: [] },
  ];
  const out = normalizeLayout(stored, def);
  assert.deepEqual(out.map((s) => s.id), ['main', `${CUSTOM_SECTION_PREFIX}abc`, 'other']);
  assert.deepEqual(out[1], { id: `${CUSTOM_SECTION_PREFIX}abc`, title: 'Моё', keys: ['siWebEnabled'] });
  // покинувший «main» ключ не дублируется: home-докидка идёт только не размещённым
  assert.deepEqual(out[0].keys, ['name']);
  assert.deepEqual(out[2].keys, ['limits']);
});

test('normalizeLayout: пустой пользовательский раздел переживает загрузку (зона дропа)', () => {
  const def = defaultLayout(GROUPS);
  const out = normalizeLayout(
    [
      { id: 'main', title: 'Основное', keys: ['name', 'siWebEnabled'] },
      { id: 'other', title: 'Прочее', keys: ['limits'] },
      { id: `${CUSTOM_SECTION_PREFIX}x1`, title: 'Новый раздел', keys: [] },
    ],
    def,
  );
  assert.equal(out.length, 3);
  assert.deepEqual(out[2], { id: `${CUSTOM_SECTION_PREFIX}x1`, title: 'Новый раздел', keys: [] });
});

test('normalizeLayout: незнакомый id без префикса пользователя — мусор, убирается', () => {
  const def = defaultLayout(GROUPS);
  const out = normalizeLayout(
    [
      { id: 'main', title: 'Основное', keys: ['name'] },
      { id: 'whenever-12', title: 'Не наш', keys: ['siWebEnabled'] },
      { id: 'other', title: 'Прочее', keys: ['limits'] },
    ],
    def,
  );
  assert.deepEqual(out.map((s) => s.id), ['main', 'other']);
  assert.deepEqual(out[0].keys, ['name', 'siWebEnabled']); // вернувшийся домой ключ дописан в «родной»
});

test('normalizeLayout: дубль пользовательского id берётся один раз', () => {
  const def = defaultLayout(GROUPS);
  const out = normalizeLayout(
    [
      { id: 'main', title: 'Основное', keys: [] },
      { id: `${CUSTOM_SECTION_PREFIX}dup`, title: 'Первый', keys: ['name'] },
      { id: `${CUSTOM_SECTION_PREFIX}dup`, title: 'Второй', keys: ['limits'] },
      { id: 'other', title: 'Прочее', keys: [] },
    ],
    def,
  );
  assert.equal(out.filter((s) => s.id === `${CUSTOM_SECTION_PREFIX}dup`).length, 1);
  assert.equal(out.find((s) => s.id === `${CUSTOM_SECTION_PREFIX}dup`)?.title, 'Первый');
});

test('isCustomSection + sectionTitle: префикс и инвариант переименования', () => {
  assert.ok(isCustomSection(`${CUSTOM_SECTION_PREFIX}zz`));
  assert.ok(!isCustomSection('other'));
  assert.equal(sectionTitle('Моё', 'Основное'), 'Моё');
  assert.equal(sectionTitle('  ', 'Основное'), 'Основное');
});

test('moveField: перенос в пользовательский раздел (key=null — в конец)', () => {
  const layout = defaultLayout(GROUPS).concat({ id: `${CUSTOM_SECTION_PREFIX}n1`, title: 'Новый раздел', keys: [] });
  const out = moveField(layout, 'siWebEnabled', `${CUSTOM_SECTION_PREFIX}n1`, null, true);
  assert.deepEqual(out.find((s) => s.id === 'main')?.keys, ['name']);
  assert.deepEqual(out.find((s) => s.id === `${CUSTOM_SECTION_PREFIX}n1`)?.keys, ['siWebEnabled']);
});

test('normalizeTexts: подписи и пояснения вложенных узлов живут под ключом-путём', () => {
  const def = defaultLayout(GROUPS);
  const out = normalizeTexts(
    { name: 'Своё название', 'limits.maxAmount.mas': 'Своя подпись', 'unknownField.deep': 'чужой ключ', tooLong: '  ' },
    def,
    FIELD_LABEL_MAX,
  );
  // известен корень пути — известна и подпись подполя; чужие и пустые записи срезаются
  assert.deepEqual(out, { name: 'Своё название', 'limits.maxAmount.mas': 'Своя подпись' });
});

test('removeSection: удаляет только пустой пользовательский раздел', () => {
  const customEmpty = `${CUSTOM_SECTION_PREFIX}empty`;
  const customFull = `${CUSTOM_SECTION_PREFIX}full`;
  const layout = [
    { id: 'main', title: 'Основное', keys: [] },
    { id: customEmpty, title: 'Пустой', keys: [] },
    { id: customFull, title: 'С полем', keys: ['name'] },
  ];
  assert.deepEqual(
    removeSection(layout, customEmpty).map((s) => s.id),
    ['main', customFull],
  );
  // системный и непустой не удаляются
  assert.equal(removeSection(layout, 'main').length, 3);
  assert.equal(removeSection(layout, customFull).length, 3);
});

