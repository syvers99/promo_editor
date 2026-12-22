import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areScreensEqual,
  cloneScreens,
  initializeEditorSession,
} from '../sessionInit.ts';
import { compileDocument } from '../documentScreens.ts';
import { blankDoc } from '../nodeMeta.ts';
import type { DocumentScreenState } from '../types.ts';

test('cloneScreens: создаёт глубокую копию без разделения ссылок с оригиналом', () => {
  const original: DocumentScreenState[] = [
    { screenId: 's1', title: 'Экран 1', content: { nested: { count: 1 } }, isPredefined: true },
    { screenId: 's2', title: 'Экран 2', content: null },
  ];
  const cloned = cloneScreens(original);
  assert.deepEqual(cloned, original);
  assert.notEqual(cloned, original);
  assert.notEqual(cloned[0], original[0]);
  (cloned[0].content as { nested: { count: number } }).nested.count = 99;
  assert.equal((original[0].content as { nested: { count: number } }).nested.count, 1);
});

test('areScreensEqual: сравнивает состав, порядок, заголовки и содержимое', () => {
  const a: DocumentScreenState[] = [
    { screenId: 's1', title: 'Один', content: { x: 1 } },
    { screenId: 's2', title: 'Два', content: null },
  ];
  const b = cloneScreens(a);
  assert.equal(areScreensEqual(a, b), true);
  assert.equal(areScreensEqual(a, [a[1], a[0]]), false);
  assert.equal(areScreensEqual(a, [{ ...a[0], title: 'Другой' }, a[1]]), false);
  assert.equal(areScreensEqual(a, [{ ...a[0], content: { x: 2 } }, a[1]]), false);
  assert.equal(areScreensEqual(a, [a[0]]), false);
});

test('initializeEditorSession (new-blank): строит экраны из blankDoc с blank=true', () => {
  const session = initializeEditorSession({ mode: 'new-blank' });
  assert.equal(session.blank, true);
  assert.ok(session.screens.length > 0);
  assert.equal(areScreensEqual(session.screens, session.baselineScreens), true);
  assert.notEqual(session.screens, session.baselineScreens);
  assert.deepEqual(compileDocument(session.screens).doc, blankDoc());
});

test('initializeEditorSession (new-doc): ровно 2 пустых предустановленных экрана', () => {
  const session = initializeEditorSession({ mode: 'new-doc' });
  assert.equal(session.blank, false);
  assert.deepEqual(session.screens, [
    { screenId: 'scr_settings', title: 'Настройки', content: null, isPredefined: true },
    { screenId: 'scr_base', title: 'Базовый экран', content: null, isPredefined: true },
  ]);
  assert.equal(areScreensEqual(session.screens, session.baselineScreens), true);
  assert.deepEqual(compileDocument(session.screens).doc, {});
});

test('initializeEditorSession (template): клонирует document.screens при наличии document', () => {
  const docScreens: DocumentScreenState[] = [
    { screenId: 'scr_a', title: 'Прогресс', content: { progress: { step: 1 } } },
    { screenId: 'scr_b', title: 'Пустой', content: null },
  ];
  const session = initializeEditorSession({
    mode: 'template',
    settings: { progress: { step: 1 } },
    document: { v: 1, screens: docScreens },
  });
  assert.equal(session.blank, false);
  assert.deepEqual(session.screens, docScreens);
  assert.notEqual(session.screens, docScreens);
  assert.equal(areScreensEqual(session.screens, session.baselineScreens), true);
});

test('initializeEditorSession (template): без document разбивает ключи settings по экранам', () => {
  const session = initializeEditorSession({
    mode: 'template',
    settings: {
      head: { title: 'Акция' },
      customUnknownKey: { flag: true },
    },
    overviewLabels: { head: 'Заголовок акции' },
  });
  assert.equal(session.blank, false);
  assert.equal(session.screens.length, 2);
  assert.equal(session.screens[0]?.title, 'Заголовок акции');
  assert.deepEqual(session.screens[0]?.content, { head: { title: 'Акция' } });
  assert.equal(session.screens[1]?.title, 'Экран 1');
  assert.deepEqual(session.screens[1]?.content, { customUnknownKey: { flag: true } });
  assert.deepEqual(compileDocument(session.screens).doc, {
    head: { title: 'Акция' },
    customUnknownKey: { flag: true },
  });
});

test('initializeEditorSession (edit): восстанавливает document.screens или делает legacy-нарезку', () => {
  const withDoc = initializeEditorSession({
    mode: 'edit',
    settings: { a: 1 },
    document: { v: 1, screens: [{ screenId: 's1', title: 'Мой экран', content: { a: 1 } }] },
    blank: true,
  });
  assert.equal(withDoc.blank, true);
  assert.deepEqual(withDoc.screens, [{ screenId: 's1', title: 'Мой экран', content: { a: 1 } }]);

  const legacy = initializeEditorSession({
    mode: 'edit',
    settings: { checkReward: { amount: 100 } },
    document: null,
  });
  assert.equal(legacy.blank, false);
  assert.ok(legacy.screens.length >= 1);
  assert.deepEqual(compileDocument(legacy.screens).doc, { checkReward: { amount: 100 } });
});
