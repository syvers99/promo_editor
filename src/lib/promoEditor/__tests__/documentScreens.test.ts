import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addEmptyScreen,
  compileDocument,
  formatScreenJsonText,
  generateScreenId,
  generateUniqueScreenTitle,
  removeScreen,
  renameScreen,
  reorderScreens,
  SCREEN_ID_RE,
  toPromotionDocumentPayload,
  validateScreenJsonText,
  validateScreenTitle,
} from '../documentScreens.ts';
import type { DocumentScreenState } from '../types.ts';

test('generateScreenId: генерирует уникальные ID, совместимые с SAFE_ID', () => {
  const existing = ['screen', 'screen_1', '__overview', '__params'];
  const id1 = generateScreenId(existing);
  assert.ok(SCREEN_ID_RE.test(id1));
  assert.ok(!existing.includes(id1));

  const id2 = generateScreenId([...existing, id1]);
  assert.ok(SCREEN_ID_RE.test(id2));
  assert.notEqual(id1, id2);

  // Префикс с недопустимыми символами санитизируется
  const sanitized = generateScreenId([], 'мой экран!@#');
  assert.ok(SCREEN_ID_RE.test(sanitized));
});

test('generateUniqueScreenTitle и addEmptyScreen: автоименование Экран -> Экран 2 -> Экран 3 (TD-T04)', () => {
  const s0: DocumentScreenState[] = [];
  const r1 = addEmptyScreen(s0);
  assert.equal(r1.added.title, 'Экран');
  assert.equal(r1.added.content, null);
  assert.equal(r1.screens.length, 1);
  // Входной массив не мутирован
  assert.equal(s0.length, 0);

  const r2 = addEmptyScreen(r1.screens);
  assert.equal(r2.added.title, 'Экран 2');

  const r3 = addEmptyScreen(r2.screens);
  assert.equal(r3.added.title, 'Экран 3');

  // Если удалить «Экран 2», следующий снова получит «Экран 2»
  const without2 = removeScreen(r3.screens, r2.added.screenId);
  assert.equal(generateUniqueScreenTitle(without2), 'Экран 2');
});

test('validateScreenTitle и renameScreen: длина 1..50 и case-sensitive уникальность (TD-T04)', () => {
  const screens: DocumentScreenState[] = [
    { screenId: 's1', title: 'Экран', content: null },
    { screenId: 's2', title: 'Настройки', content: null },
  ];

  assert.equal(validateScreenTitle('   ', screens, 's1').ok, false);
  assert.equal(validateScreenTitle('а'.repeat(51), screens, 's1').ok, false);
  assert.deepEqual(validateScreenTitle('а'.repeat(50), screens, 's1'), {
    ok: true,
    title: 'а'.repeat(50),
  });

  // Дубликат чужого экрана запрещён
  assert.equal(validateScreenTitle('Настройки', screens, 's1').ok, false);
  // Другой регистр разрешён (case-sensitive)
  assert.deepEqual(validateScreenTitle('настройки', screens, 's1'), {
    ok: true,
    title: 'настройки',
  });
  // Текущее собственное имя разрешено (после trim)
  assert.deepEqual(validateScreenTitle('  Экран  ', screens, 's1'), {
    ok: true,
    title: 'Экран',
  });

  const renamed = renameScreen(screens, 's1', '  Новый экран  ');
  assert.equal(renamed.ok, true);
  if (renamed.ok) {
    assert.equal(renamed.screens[0].title, 'Новый экран');
    assert.equal(screens[0].title, 'Экран'); // исходник не мутирован
  }
});

test('reorderScreens и removeScreen: перестановка и удаление вплоть до [] (TD-T05)', () => {
  const screens: DocumentScreenState[] = [
    { screenId: 'a', title: 'A', content: null, isPredefined: true },
    { screenId: 'b', title: 'B', content: { x: 1 } },
    { screenId: 'c', title: 'C', content: { y: 2 } },
  ];

  const reordered = reorderScreens(screens, 0, 2);
  assert.deepEqual(
    reordered.map((s) => s.screenId),
    ['b', 'c', 'a'],
  );
  assert.deepEqual(
    screens.map((s) => s.screenId),
    ['a', 'b', 'c'],
  );

  let current = removeScreen(reordered, 'a');
  current = removeScreen(current, 'b');
  current = removeScreen(current, 'c');
  assert.deepEqual(current, []);
});

test('validateScreenJsonText и formatScreenJsonText (TD-T06)', () => {
  assert.deepEqual(validateScreenJsonText(''), { ok: true, content: null });
  assert.deepEqual(validateScreenJsonText('   \n\t  '), { ok: true, content: null });
  assert.deepEqual(validateScreenJsonText('{"a": 1, "b": [2]}'), {
    ok: true,
    content: { a: 1, b: [2] },
  });

  assert.equal(validateScreenJsonText('[1, 2]').ok, false);
  assert.equal(validateScreenJsonText('"строка"').ok, false);
  assert.equal(validateScreenJsonText('123').ok, false);
  assert.equal(validateScreenJsonText('null').ok, false);
  assert.equal(validateScreenJsonText('{broken').ok, false);

  assert.deepEqual(formatScreenJsonText('   '), { ok: true, text: '', content: null });
  const formatted = formatScreenJsonText('{"b":2,"a":1}');
  assert.equal(formatted.ok, true);
  if (formatted.ok) {
    assert.equal(formatted.text, '{\n  "b": 2,\n  "a": 1\n}');
  }
});

test('compileDocument: объединяет ключи в порядке экранов, пустые -> {}, выявляет конфликты (TD-T07)', () => {
  assert.deepEqual(compileDocument([]), { doc: {}, conflicts: [] });
  assert.deepEqual(
    compileDocument([
      { screenId: 's1', title: 'Пустой', content: null },
      { screenId: 's2', title: 'Пустой объект', content: {} },
    ]),
    { doc: {}, conflicts: [] },
  );

  const okResult = compileDocument([
    { screenId: 's1', title: 'Настройки', content: { meta: { v: 1 } } },
    { screenId: 's2', title: 'Пустой', content: null },
    { screenId: 's3', title: 'Экран', content: { title: 'Hi', flag: true } },
  ]);
  assert.deepEqual(okResult.conflicts, []);
  assert.deepEqual(Object.keys(okResult.doc), ['meta', 'title', 'flag']);
  assert.deepEqual(okResult.doc, { meta: { v: 1 }, title: 'Hi', flag: true });

  const conflictResult = compileDocument([
    { screenId: 's1', title: 'Первый', content: { common: 1, a: 10 } },
    { screenId: 's2', title: 'Второй', content: { common: 2, b: 20 } },
  ]);
  assert.equal(conflictResult.conflicts.length, 1);
  assert.deepEqual(conflictResult.conflicts[0], {
    key: 'common',
    screens: [
      { screenId: 's1', title: 'Первый' },
      { screenId: 's2', title: 'Второй' },
    ],
  });

  const payload = toPromotionDocumentPayload([
    { screenId: 's1', title: '  Первый  ', content: { a: 1 }, isPredefined: true },
  ]);
  assert.deepEqual(payload, {
    v: 1,
    screens: [{ screenId: 's1', title: 'Первый', content: { a: 1 } }],
  });
});
