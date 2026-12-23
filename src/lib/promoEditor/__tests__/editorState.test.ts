import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialState,
  editorReducer,
  selectChangedScreenIds,
  selectCompiledDocument,
  selectIsDirty,
  selectScreenContent,
  type EditorState,
} from '../../../components/promo-editor/state.ts';
import { compileDocument } from '../documentScreens.ts';
import { initialParams } from '../payload.ts';
import type { DocumentScreenState } from '../types.ts';

function stateWithScreens(screens: DocumentScreenState[]): EditorState {
  const base = createInitialState();
  const compiledDoc = compileDocument(screens).doc;
  const params = initialParams(compiledDoc);
  return editorReducer(base, {
    t: 'load',
    snap: { doc: compiledDoc, params, meta: {} },
    screens,
    baselineScreens: screens,
    mode: 'edit',
    id: 42,
  });
}

test('createInitialState: инициализирует screens[], baselineScreens[] и производный doc', () => {
  const state = createInitialState();
  assert.ok(state.screens.length > 0);
  assert.deepEqual(state.screens, state.baselineScreens);
  assert.ok(Object.keys(state.doc).length > 0);
  assert.deepEqual(state.doc, state.baseline);
});

test('editorReducer: addScreen, renameScreen, reorderScreens, removeScreen и undo/redo', () => {
  let s = stateWithScreens([
    { screenId: 'scr_1', title: 'Настройки', content: { a: 1 } },
    { screenId: 'scr_2', title: 'Базовый экран', content: { b: 2 } },
  ]);

  // addScreen
  s = editorReducer(s, { t: 'addScreen' });
  assert.equal(s.screens.length, 3);
  assert.equal(s.screens[2]?.title, 'Экран');
  assert.equal(s.screens[2]?.content, null);
  assert.equal(s.past.length, 1);

  // renameScreen (валидное и невалидное переименование)
  const addedId = s.screens[2]!.screenId;
  const rejected = editorReducer(s, { t: 'renameScreen', screenId: addedId, title: 'Настройки' });
  assert.equal(rejected, s);
  s = editorReducer(s, { t: 'renameScreen', screenId: addedId, title: 'Бонус' });
  assert.equal(s.screens[2]?.title, 'Бонус');

  // reorderScreens
  s = editorReducer(s, { t: 'reorderScreens', fromIndex: 2, toIndex: 0 });
  assert.deepEqual(s.screens.map((x) => x.title), ['Бонус', 'Настройки', 'Базовый экран']);

  // removeScreen
  s = editorReducer(s, { t: 'removeScreen', screenId: addedId });
  assert.deepEqual(s.screens.map((x) => x.title), ['Настройки', 'Базовый экран']);

  // undo возвращает удалённый экран, redo снова удаляет
  s = editorReducer(s, { t: 'undo' });
  assert.deepEqual(s.screens.map((x) => x.title), ['Бонус', 'Настройки', 'Базовый экран']);
  s = editorReducer(s, { t: 'redo' });
  assert.deepEqual(s.screens.map((x) => x.title), ['Настройки', 'Базовый экран']);
});

test('editorReducer: setScreenContent обновляет производный doc и сохраняет порядок экранов', () => {
  let s = stateWithScreens([
    { screenId: 'scr_1', title: 'Первый', content: { a: 1 } },
    { screenId: 'scr_2', title: 'Второй', content: null },
  ]);
  s = editorReducer(s, { t: 'setScreenContent', screenId: 'scr_2', content: { b: 2 } });
  assert.deepEqual(s.doc, { a: 1, b: 2 });
  assert.deepEqual(s.screens[1]?.content, { b: 2 });
  assert.deepEqual(s.baseline, { a: 1 });
});

test('editorReducer: set по JsonPath обновляет соответствующий экран и пересчитывает doc', () => {
  let s = stateWithScreens([
    { screenId: 'scr_1', title: 'Первый', content: { head: { title: 'Old' } } },
    { screenId: 'scr_2', title: 'Второй', content: { tail: { count: 1 } } },
  ]);
  s = editorReducer(s, { t: 'set', path: ['tail', 'count'], value: 5 });
  assert.deepEqual(s.screens[1]?.content, { tail: { count: 5 } });
  assert.deepEqual(s.doc, { head: { title: 'Old' }, tail: { count: 5 } });

  // resetAll откатывает к baselineScreens
  s = editorReducer(s, { t: 'resetAll' });
  assert.deepEqual(s.screens[1]?.content, { tail: { count: 1 } });
  assert.deepEqual(s.doc, { head: { title: 'Old' }, tail: { count: 1 } });
});

test('editorReducer: saved синхронизирует baselineScreens и baseline с текущими screens', () => {
  let s = stateWithScreens([
    { screenId: 'scr_1', title: 'Первый', content: { a: 1 } },
  ]);
  s = editorReducer(s, { t: 'setScreenContent', screenId: 'scr_1', content: { a: 2 } });
  assert.deepEqual(s.baseline, { a: 1 });
  s = editorReducer(s, { t: 'saved', id: 99, doc: { a: 2 }, params: s.params });
  assert.equal(s.mode, 'edit');
  assert.equal(s.id, 99);
  assert.deepEqual(s.baseline, { a: 2 });
  assert.deepEqual(s.baselineScreens, s.screens);
});

test('селекторы state.ts: selectCompiledDocument, selectScreenContent, selectChangedScreenIds, selectIsDirty', () => {
  let s = stateWithScreens([
    { screenId: 'scr_1', title: 'Первый', content: { shared: 1 } },
    { screenId: 'scr_2', title: 'Второй', content: null },
  ]);
  assert.equal(selectIsDirty(s), false);
  assert.equal(selectChangedScreenIds(s).size, 0);
  assert.deepEqual(selectScreenContent(s, 'scr_1'), { shared: 1 });
  assert.equal(selectScreenContent(s, 'scr_2'), null);

  s = editorReducer(s, { t: 'setScreenContent', screenId: 'scr_2', content: { shared: 2 } });
  assert.equal(selectIsDirty(s), true);
  assert.deepEqual([...selectChangedScreenIds(s)], ['scr_2']);

  const compiled = selectCompiledDocument(s);
  assert.equal(compiled.conflicts.length, 1);
  assert.equal(compiled.conflicts[0]?.key, 'shared');
});

test('editorReducer: screenId остаётся неизменным при переименовании, перестановке и редактировании (сохранность views)', () => {
  let s = stateWithScreens([
    { screenId: 'scr_alpha', title: 'Альфа', content: { a: 1 } },
    { screenId: 'scr_beta', title: 'Бета', content: { b: 2 } },
  ]);
  s = editorReducer(s, { t: 'renameScreen', screenId: 'scr_alpha', title: 'Альфа-2' });
  s = editorReducer(s, { t: 'reorderScreens', fromIndex: 0, toIndex: 1 });
  s = editorReducer(s, { t: 'setScreenContent', screenId: 'scr_alpha', content: { a: 99 } });

  assert.deepEqual(
    s.screens.map((item) => ({ screenId: item.screenId, title: item.title })),
    [
      { screenId: 'scr_beta', title: 'Бета' },
      { screenId: 'scr_alpha', title: 'Альфа-2' },
    ],
  );
  assert.deepEqual(selectScreenContent(s, 'scr_alpha'), { a: 99 });
});

test('editorReducer: setParams заменяет параметры с поддержкой undo, не затрагивая screens', () => {
  let s = stateWithScreens([{ screenId: 'scr_1', title: 'Первый', content: { a: 1 } }]);
  const prevName = s.params.name;
  const nextParams = { ...s.params, name: 'Импортированная', active: true };
  s = editorReducer(s, { t: 'setParams', params: nextParams });
  assert.equal(s.params.name, 'Импортированная');
  assert.equal(s.params.active, true);
  assert.deepEqual(s.doc, { a: 1 });
  assert.equal(s.past.length, 1);

  s = editorReducer(s, { t: 'undo' });
  assert.equal(s.params.name, prevName);
  assert.deepEqual(s.doc, { a: 1 });
});

test('selectIsDirty и baselineParams: загруженная промоакция с непустыми параметрами чиста до первой правки', () => {
  const base = createInitialState();
  const screens: DocumentScreenState[] = [{ screenId: 'scr_1', title: 'Первый', content: { a: 1 } }];
  const doc = compileDocument(screens).doc;
  const loadedParams = {
    ...initialParams(doc),
    type: 'BONUS',
    description: 'Описание из БД',
    channel: 'APP',
    active: false,
  };

  let s = editorReducer(base, {
    t: 'load',
    snap: { doc, params: loadedParams, meta: {} },
    screens,
    baselineScreens: screens,
    mode: 'edit',
    id: 77,
  });

  assert.equal(selectIsDirty(s), false);

  s = editorReducer(s, { t: 'param', key: 'description', value: 'Новое описание' });
  assert.equal(selectIsDirty(s), true);

  s = editorReducer(s, { t: 'revertParam', key: 'description' });
  assert.equal(selectIsDirty(s), false);
  assert.equal(s.params.description, 'Описание из БД');

  s = editorReducer(s, { t: 'param', key: 'type', value: 'CASHBACK' });
  assert.equal(selectIsDirty(s), true);
  s = editorReducer(s, { t: 'resetAll' });
  assert.equal(selectIsDirty(s), false);
  assert.equal(s.params.type, 'BONUS');
});

test('load с отдельным baselineParams (черновик поверх записи БД) сохраняет dirty-состояние', () => {
  const base = createInitialState();
  const screens: DocumentScreenState[] = [{ screenId: 'scr_1', title: 'Первый', content: { a: 1 } }];
  const doc = compileDocument(screens).doc;
  const dbParams = { ...initialParams(doc), type: 'BONUS' };
  const draftParams = { ...dbParams, type: 'CASHBACK' };

  const s = editorReducer(base, {
    t: 'load',
    snap: { doc, params: draftParams, meta: {} },
    screens,
    baselineScreens: screens,
    baselineParams: dbParams,
    mode: 'edit',
    id: 77,
  });

  assert.equal(selectIsDirty(s), true);
  assert.equal(s.baselineParams.type, 'BONUS');
  assert.equal(s.params.type, 'CASHBACK');
});



