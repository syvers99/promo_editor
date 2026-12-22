import test from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_META } from '../fieldLabels.ts';
import {
  LAYOUT_PAYLOAD_MAX_BYTES,
  SCREEN_HINTS_MAX,
  SCREEN_LABELS_MAX,
  SCREEN_NODE_KEY_MAX,
  SCREEN_ORDER_KEYS_MAX,
  SCREEN_ORDER_NODES_MAX,
  SCREENS_PAYLOAD_MAX_BYTES,
  SCREEN_TEMPLATES_MAX,
} from '../layoutSchema.ts';
import {
  SCREEN_ROOT_KEY,
  TEMPLATE_PLACEHOLDER,
  applyViewOrder,
  canonicalViewKey,
  itemTitleOf,
  legacyFromNameLayout,
  mergeStoredScreenViews,
  moveInViewKeys,
  normalizeScreenViews,
  pruneScreenViews,
  renameViewRecord,
  screensPayloadOf,
  shiftArrayViewRecords,
  toViewKey,
  viewEditableKey,
  viewOrderKeyAllowed,
  viewTextKeyAllowed,
  type ScreenView,
  type ScreenViews,
} from '../screenViews.ts';
import type { JsonObject, ScreenDef } from '../types.ts';

// ── фикстуры ───────────────────────────────────────────────────────────────────────────────────

const doc = (): JsonObject => ({
  name: 'Новогодняя',
  limits: { maxAmount: 1, disclaimerDetail: { key: 'k' } },
  checkReward: {
    secondDescription: 'a',
    completed: { title: 'b', button: { action: 'c' } },
    titles: ['x', 'y', 'z'],
  },
  progress: { conditions: { OPENBA: { titles: [{ text: 't1' }, { text: 't2' }] } } },
});

const SCREENS: ScreenDef[] = [
  { id: 'name', label: 'Название акции', keys: ['name', 'limits'], group: true },
  { id: 'checkReward', label: 'Экран обмена', keys: ['checkReward'], group: false },
  { id: 'progress', label: 'Прогресс', keys: ['progress'], group: false },
];

/** Строка вида экрана: в фикстурах правится только нужное, остальное — пустые словари. */
const v = (over: Partial<ScreenView>): ScreenView => ({ labels: {}, hints: {}, templates: {}, order: {}, ...over });

// ── A1/A2: ключ пути и нормализация ─────────────────────────────────────────────────────────────

test('canonicalViewKey: относительный путь, индекс только на конце, потолок длины (§6.1)', () => {
  assert.equal(canonicalViewKey('completed.title'), 'completed.title');
  assert.equal(canonicalViewKey('conditions.OPENBA.titles.2'), 'conditions.OPENBA.titles.2');
  // индекс в середине пути: глубже индекса узел — данные, записи запрещены (Д-20)
  assert.equal(canonicalViewKey('titles.0.text'), null);
  assert.equal(canonicalViewKey('titles.0.text.upper'), null);
  // больше восьми объектных сегментов
  assert.equal(canonicalViewKey('a.b.c.d.e.f.g.h.i'), null);
  assert.equal(canonicalViewKey('a.b.c.d.e.f.g.h'), 'a.b.c.d.e.f.g.h');
  // служебные символы и пустые сегменты
  assert.equal(canonicalViewKey('a..b'), null);
  assert.equal(canonicalViewKey('привет'), null);
  assert.equal(canonicalViewKey(''), null);
  assert.equal(canonicalViewKey('  completed '), 'completed');
  // индекс канонический: `02` и `2` — одна позиция, иначе перенос записей промахнётся
  assert.equal(canonicalViewKey('titles.02'), 'titles.2');
  // ключ длиннее потолка Д-6
  assert.equal(canonicalViewKey(`a.${'b'.repeat(SCREEN_NODE_KEY_MAX)}`), null);
  // элемент массива в корне экрана — одиночный индекс
  assert.equal(canonicalViewKey('0'), '0');
});

test('viewEditableKey: единое правило аффорданса для рендера и схемы (FR-24)', () => {
  assert.equal(viewEditableKey('completed.title'), true);
  assert.equal(viewEditableKey('titles.2'), true);
  assert.equal(viewEditableKey(SCREEN_ROOT_KEY), true);
  assert.equal(viewEditableKey('titles.2.text'), false);
});

test('toViewKey: путь документа становится относительным путём экрана', () => {
  const screen = SCREENS[1];
  assert.equal(toViewKey(screen, ['checkReward', 'completed', 'title']), 'completed.title');
  assert.equal(toViewKey(screen, ['checkReward']), SCREEN_ROOT_KEY);
  assert.equal(toViewKey(screen, ['progress', 'conditions']), null);
  assert.equal(toViewKey(screen, []), null);
  // «сборный» экран: его дети — ключи верхнего уровня документа, путь остаётся путём от корня (Д-4)
  const group = SCREENS[0];
  assert.equal(toViewKey(group, ['limits', 'disclaimerDetail']), 'limits.disclaimerDetail');
  assert.equal(toViewKey(group, ['name']), 'name');
  // чужой ключ и «сам экран» у сборного экрана нет: порядок верхнего уровня настраивает макет `name`
  assert.equal(toViewKey(group, ['checkReward']), null);
  assert.equal(toViewKey(group, [SCREEN_ROOT_KEY]), null);
});

test('normalizeScreenViews: неизвестные экраны пропускаются, сборный экран — только порядок детей', () => {
  const stored = {
    v: 2,
    screens: {
      checkReward: { labels: { secondDescription: 'Своё' } },
      name: { labels: { limits: 'не должно появиться' } },
      wheneverItsGone: { labels: { old: 'мусор' } },
    },
  };
  const out = normalizeScreenViews(stored, SCREENS, doc());
  assert.deepEqual(Object.keys(out), ['checkReward']);
  assert.deepEqual(out.checkReward.labels, { secondDescription: 'Своё' });
});

test('сборный экран: тексты и шаблоны принадлежат макету `name`, в screens остаётся вложенный порядок (Д-4, Д-16)', () => {
  const stored = {
    name: {
      labels: { limits: 'Подпись — в макете name' },
      hints: { limits: 'Пояснение — в макете name', [SCREEN_ROOT_KEY]: 'Пояснение экрана' },
      templates: { limits: 'шаблон {n}' },
      // порядок верхнего уровня сборного экрана — разделы макета `name`, вложенный — вид экранов
      order: { '': ['limits', 'name'], limits: ['disclaimerDetail', 'maxAmount'] },
    },
  };
  const out = normalizeScreenViews(stored, SCREENS, doc()).name;
  assert.deepEqual(out.labels, {});
  assert.deepEqual(out.hints, {});
  assert.deepEqual(out.templates, {});
  assert.deepEqual(Object.keys(out.order), ['limits']);
  assert.deepEqual(out.order.limits, ['disclaimerDetail', 'maxAmount']);

  // то же самое prune обязана назвать: оператор видит, что со строки сборного экрана снято
  const { removed } = pruneScreenViews(doc(), SCREENS, { name: stored.name as ScreenView });
  assert.deepEqual(
    removed.map((r) => `${r.kind}.${r.key}`),
    ['label.limits', 'hint.limits', 'hint.@', 'template.limits', 'order.'],
  );
});

test('normalizeScreenViews: принимает и payload v2, и голодную карту экранов (localStorage, черновик)', () => {
  const bare = { checkReward: { labels: { secondDescription: 'Своё' } } };
  assert.deepEqual(normalizeScreenViews(bare, SCREENS, doc()).checkReward.labels, { secondDescription: 'Своё' });
  assert.deepEqual(normalizeScreenViews({ v: 1 }, SCREENS, doc()), {});
  assert.deepEqual(normalizeScreenViews(null, SCREENS, doc()), {});
});

test('normalizeScreenViews: пустые и словарные тексты — не правки, индекс в середине пути снимается', () => {
  const stored = {
    checkReward: {
      labels: {
        secondDescription: FIELD_META.secondDescription.label, // совпало со словарём → записи нет
        completed: '  Доступный   обмен  ', // нормализация пробелов
        titles: '',
        'titles.0.text': 'подпись поля внутри элемента', // Д-20
        'completed.title': 'Заголовок состояния',
      },
      hints: { 'titles.1': 'Пояснение элемента допустимо: индекс на конце' },
    },
  };
  const out = normalizeScreenViews(stored, SCREENS, doc()).checkReward;
  assert.deepEqual(out.labels, { completed: 'Доступный обмен', 'completed.title': 'Заголовок состояния' });
  assert.deepEqual(out.hints, { 'titles.1': 'Пояснение элемента допустимо: индекс на конце' });
});

test('normalizeScreenViews: запись совпадает со своим исходным текстом у элемента — остаётся (словаря нет)', () => {
  const out = normalizeScreenViews({ checkReward: { labels: { 'titles.1': 'x' } } }, SCREENS, doc()).checkReward;
  assert.deepEqual(out.labels, { 'titles.1': 'x' });
});

test('normalizeScreenViews: шаблоны элементов требуют {n}; индекс в ключе шаблона запрещён (Д-18)', () => {
  const stored = {
    progress: {
      templates: {
        'conditions.OPENBA.titles': `Стимул №${TEMPLATE_PLACEHOLDER}`,
        'conditions.OPENBA.titles.1': 'шаблон одного элемента — не шаблон',
        'conditions.OPENBA': 'без плейсхолдера',
      },
    },
  };
  const out = normalizeScreenViews(stored, SCREENS, doc()).progress;
  assert.deepEqual(out.templates, { 'conditions.OPENBA.titles': 'Стимул №{n}' });
});

test('normalizeScreenViews: порядок детей — удалённые убираются, новые дописываются в конец (§6.1)', () => {
  const stored = {
    checkReward: {
      order: {
        '': ['completed', 'нет-в-документе', 'secondDescription'],
        completed: ['button'],
        titles: ['2'], // порядок элементов массива — данные (Д-11)
      },
    },
  };
  const out = normalizeScreenViews(stored, SCREENS, doc()).checkReward;
  // перечисленные — первыми в этом порядке, неперечисленные дописаны в порядке документа
  assert.deepEqual(out.order[''], ['completed', 'secondDescription', 'titles']);
  assert.deepEqual(out.order.completed, ['button', 'title']);
  assert.equal('titles' in out.order, false);
});

test('normalizeScreenViews: пустой экран в результат не попадает (payload = только diff)', () => {
  const out = normalizeScreenViews({ checkReward: { labels: { secondDescription: '   ' }, order: {} } }, SCREENS, doc());
  assert.deepEqual(out, {});
});

test('normalizeScreenViews: лимиты Д-6 на число записей и длину списка порядка', () => {
  const many = Object.fromEntries(Array.from({ length: SCREEN_LABELS_MAX + 20 }, (_, i) => [`f${i}`, `Имя ${i}`]));
  const wideDoc = { checkReward: many } as JsonObject;
  const labels = normalizeScreenViews({ checkReward: { labels: many } }, SCREENS, wideDoc).checkReward.labels;
  assert.equal(Object.keys(labels).length, SCREEN_LABELS_MAX);

  const nodes: JsonObject = { progress: {} };
  const wideOrder: Record<string, string[]> = {};
  for (let i = 0; i < SCREEN_ORDER_NODES_MAX + 10; i++) {
    (nodes.progress as JsonObject)[`n${i}`] = { a: 1 };
    wideOrder[`n${i}`] = ['a', 'b'];
  }
  const order = normalizeScreenViews({ progress: { order: wideOrder } }, SCREENS, nodes).progress.order;
  assert.equal(Object.keys(order).length, SCREEN_ORDER_NODES_MAX);

  // длина списка порядка одного узла
  const children = Object.fromEntries(Array.from({ length: SCREEN_ORDER_KEYS_MAX + 30 }, (_, i) => [`c${i}`, 1]));
  const deep = { checkReward: { completed: children } } as JsonObject;
  const list = normalizeScreenViews({ checkReward: { order: { completed: Object.keys(children) } } }, SCREENS, deep).checkReward.order;
  assert.equal(list.completed.length, SCREEN_ORDER_KEYS_MAX);
});

test('запись отсутствующего узла снимается молча при чтении и называется при чистке (Д-10)', () => {
  const stored = { checkReward: { labels: { gone: 'Снята' }, hints: { 'gone.deeper': 'И эта' } } };
  assert.deepEqual(normalizeScreenViews(stored, SCREENS, doc()), {});
  assert.deepEqual(normalizeScreenViews(stored, SCREENS, doc(), { blank: true }), {});
  const { views, removed } = pruneScreenViews(doc(), SCREENS, {
    checkReward: v({ labels: { gone: 'Снята' }, hints: { 'gone.deeper': 'И эта' } }),
  });
  assert.deepEqual(views, {});
  assert.deepEqual(removed, [
    { screen: 'checkReward', kind: 'label', key: 'gone' },
    { screen: 'checkReward', kind: 'hint', key: 'gone.deeper' },
  ]);
});

// ── A3: prune ───────────────────────────────────────────────────────────────────────────────────

test('pruneScreenViews: удалённый узел, переезд между экранами и исчезнувший экран (FR-12)', () => {
  const d = doc();
  const stored: ScreenViews = {
    checkReward: {
      labels: { completed: 'Своё', dealRules: 'Удалённый узел', 'titles.7': 'Позиции нет' },
      hints: { [SCREEN_ROOT_KEY]: 'Пояснение экрана' },
      templates: { titles: 'Стимул {n}', secondDescription: 'Это не массив' },
      order: { '': ['completed', 'secondDescription'], titles: ['0'] },
    },
    progress: v({ labels: { conditions: 'Ушёл на другой экран' } }),
    checkRewardOld: v({ labels: { anything: 'Экрана больше нет' }, order: { '': ['a'] } }),
  };
  // ключ переехал: `conditions` есть у `progress`, но не у `checkReward`
  stored.checkReward.labels['conditions'] = 'Переехал';

  const { views: out, removed } = pruneScreenViews(d, SCREENS, stored);

  assert.deepEqual(out.checkReward.labels, { completed: 'Своё' });
  assert.deepEqual(out.checkReward.hints, { [SCREEN_ROOT_KEY]: 'Пояснение экрана' });
  assert.deepEqual(out.checkReward.templates, { titles: 'Стимул {n}' });
  assert.deepEqual(out.checkReward.order, { '': ['completed', 'secondDescription'] });
  assert.deepEqual(out.progress.labels, { conditions: 'Ушёл на другой экран' });
  assert.equal('checkRewardOld' in out, false);
  assert.deepEqual(
    removed.map((r) => `${r.screen}.${r.kind}.${r.key}`),
    [
      'checkReward.label.dealRules',
      'checkReward.label.titles.7',
      'checkReward.label.conditions',
      'checkReward.template.secondDescription',
      'checkReward.order.titles',
      'checkRewardOld.label.anything',
      'checkRewardOld.order.',
    ],
  );
});

test('pruneScreenViews: пустой после чистки список порядка записи не занимает квоту', () => {
  const { views, removed } = pruneScreenViews(doc(), SCREENS, {
    checkReward: v({ order: { completed: ['нет-такого-ключа'] } }),
  });
  assert.deepEqual(views, {});
  assert.deepEqual(removed, [{ screen: 'checkReward', kind: 'order', key: 'completed' }]);
});

// ── A4: перенос при переименовании ключа (Д-13) ──────────────────────────────────────────────────

test('renameViewRecord: подпись, пояснение, шаблон и порядок поддерева переезжают за ключом', () => {
  const base: ScreenViews = {
    checkReward: {
      labels: { completed: 'Доступен', 'completed.title': 'Заголовок', secondDescription: 'Не трогать', 'titles.1': 'Элемент' },
      hints: { completed: 'Пояснение' },
      templates: {},
      order: { '': ['completed', 'secondDescription', 'titles'], completed: ['title', 'button'] },
    },
  };
  const { views, moved, dropped } = renameViewRecord(base, 'checkReward', 'completed', 'done');
  const v = views.checkReward;
  assert.deepEqual(v.labels, { done: 'Доступен', 'done.title': 'Заголовок', secondDescription: 'Не трогать', 'titles.1': 'Элемент' });
  assert.deepEqual(v.hints, { done: 'Пояснение' });
  // имя ребёнка в списке родителя меняется на том же месте
  assert.deepEqual(v.order[''], ['done', 'secondDescription', 'titles']);
  assert.deepEqual(v.order.done, ['title', 'button']);
  assert.equal('completed' in v.order, false);
  // исходный объект не изменён (React-состояние)
  assert.equal(base.checkReward.labels.completed, 'Доступен');
  assert.equal(dropped.length, 0);
  assert.ok(moved >= 5);
});

test('renameViewRecord: переезжает только поддерево ключа; чужие записи и корень экрана — нет', () => {
  const base: ScreenViews = {
    checkReward: { labels: { titles: 'Массив', 'titles.0': 'Элемент', secondDescription: 'Рядом' }, hints: {}, templates: { titles: '№{n}' }, order: {} },
  };
  const moved = renameViewRecord(base, 'checkReward', 'titles', 'rewards').views.checkReward;
  assert.deepEqual(moved.labels, { rewards: 'Массив', 'rewards.0': 'Элемент', secondDescription: 'Рядом' });
  // шаблон массива привязан к пути: переименование уносит и его
  assert.deepEqual(moved.templates, { rewards: '№{n}' });
  // переименование самого ключа экрана — правка «Обзора», а не вида этого экрана
  assert.equal(renameViewRecord(base, 'checkReward', SCREEN_ROOT_KEY, 'rewards').views, base);
});

test('renameViewRecord: новый путь вышел за потолок — запись снята и названа', () => {
  const deepKey = `completed.${'x'.repeat(SCREEN_NODE_KEY_MAX - 4)}`;
  const base: ScreenViews = { checkReward: { labels: { [deepKey]: 'Очень глубоко' }, hints: {}, templates: {}, order: {} } };
  const { views, dropped } = renameViewRecord(base, 'checkReward', deepKey, `${'y'.repeat(SCREEN_NODE_KEY_MAX)}.z`);
  assert.deepEqual(views.checkReward.labels, {});
  assert.deepEqual(dropped, [{ screen: 'checkReward', kind: 'label', key: deepKey }]);
});

// ── A8: индексные подписи элементов массива (Д-18) ───────────────────────────────────────────────

const items = (labels: Record<string, string>, hints: Record<string, string> = {}): ScreenViews => ({
  progress: { labels, hints, templates: { 'conditions.OPENBA.titles': 'Стимул {n}' }, order: { '': ['conditions'] } },
});

test('shiftArrayViewRecords: reorder переносит подпись за элементом, хвост сдвигается', () => {
  const { views, moved, dropped } = shiftArrayViewRecords(
    items({ 'conditions.OPENBA.titles.0': 'Первый', 'conditions.OPENBA.titles.1': 'Второй', 'conditions.OPENBA.titles.2': 'Третий' }),
    'progress',
    'conditions.OPENBA.titles',
    // тот же жест, что у `immutableReorder`: элемент 0 ставится после элемента 2 → он уезжает в конец
    { t: 'reorder', from: 0, to: 2, after: true, length: 3 },
  );
  assert.deepEqual(views.progress.labels, {
    'conditions.OPENBA.titles.2': 'Первый',
    'conditions.OPENBA.titles.0': 'Второй',
    'conditions.OPENBA.titles.1': 'Третий',
  });
  assert.equal(moved, 3);
  assert.equal(dropped.length, 0);
});

test('shiftArrayViewRecords: dup копирует подпись источника и сдвигает хвост', () => {
  const { views, moved } = shiftArrayViewRecords(
    items({ 'conditions.OPENBA.titles.0': 'Первый', 'conditions.OPENBA.titles.1': 'Второй' }),
    'progress',
    'conditions.OPENBA.titles',
    { t: 'dup', from: 0, length: 2 },
  );
  assert.deepEqual(views.progress.labels, {
    'conditions.OPENBA.titles.0': 'Первый',
    'conditions.OPENBA.titles.1': 'Первый',
    'conditions.OPENBA.titles.2': 'Второй',
  });
  assert.equal(moved, 2);
});

test('shiftArrayViewRecords: del снимает запись позиции и сдвигает хвост вниз', () => {
  const { views, moved, dropped } = shiftArrayViewRecords(
    items({ 'conditions.OPENBA.titles.0': 'Первый', 'conditions.OPENBA.titles.1': 'Второй', 'conditions.OPENBA.titles.2': 'Третий' }),
    'progress',
    'conditions.OPENBA.titles',
    { t: 'del', at: 1, length: 3 },
  );
  assert.deepEqual(views.progress.labels, { 'conditions.OPENBA.titles.0': 'Первый', 'conditions.OPENBA.titles.1': 'Третий' });
  assert.equal(moved, 1);
  assert.deepEqual(dropped, [{ screen: 'progress', kind: 'label', key: 'conditions.OPENBA.titles.1' }]);
});

test('shiftArrayViewRecords: шаблоны и чужие записи не затрагиваются, arrAdd новой позиции записей не даёт', () => {
  const src = items({ 'conditions.OPENBA.titles.0': 'Первый', 'conditions.OPENBA': 'Массив целиком' });
  const { views, dropped } = shiftArrayViewRecords(src, 'progress', 'conditions.OPENBA.titles', {
    t: 'del',
    at: 0,
    length: 2,
  });
  assert.deepEqual(views.progress.templates, { 'conditions.OPENBA.titles': 'Стимул {n}' });
  assert.deepEqual(views.progress.order, { '': ['conditions'] });
  // подпись удалённой позиции снята, подпись самого массива осталась, хвоста (индекса 1) не было
  assert.deepEqual(views.progress.labels, { 'conditions.OPENBA': 'Массив целиком' });
  assert.deepEqual(dropped, [{ screen: 'progress', kind: 'label', key: 'conditions.OPENBA.titles.0' }]);
});

test('shiftArrayViewRecords: массив в корне экрана — индексы без префикса', () => {
  const rootArray: ScreenViews = { progress: { labels: { '0': 'Первый', '1': 'Второй' }, hints: {}, templates: {}, order: {} } };
  const { views } = shiftArrayViewRecords(rootArray, 'progress', '', { t: 'del', at: 0, length: 2 });
  assert.deepEqual(views.progress.labels, { '0': 'Второй' });
});

// ── A5: миграционное чтение старой формы (§6.3) ─────────────────────────────────────────────────

test('legacyFromNameLayout: dotted-пути scope name → относительные пути внутри экрана', () => {
  const namePayload = {
    v: 1,
    sections: [],
    labels: {
      'checkReward.secondDescription': 'Описание на экране обмена!',
      'progress.conditions.OPENBA.titles.1': 'Стимул за оборот',
      // сборный экран остаётся в scope `name`
      'limits.disclaimerDetail.key': 'Ключ правила из сборного экрана',
      // мусорные flat-ключи прежней версии редактора
      secondDescription: 'старая подпись по имени поля',
      // индекс в середине пути игнорируется (Д-20)
      'progress.conditions.OPENBA.titles.0.text': 'удаляется',
      // совпадение со словарём — не правка
      'checkReward.completed': FIELD_META.completed.label,
    },
    // запись, равная ключу экрана, — пояснение самого экрана → переезжает под служебным ключом '@' (§5.3)
    hints: { checkReward: 'Пояснение внизу экрана', 'checkReward.completed': 'Что показываем, когда обмен доступен' },
  };
  const out = legacyFromNameLayout(namePayload, SCREENS);
  assert.deepEqual(out.checkReward.labels, { secondDescription: 'Описание на экране обмена!' });
  assert.deepEqual(out.checkReward.hints, { [SCREEN_ROOT_KEY]: 'Пояснение внизу экрана', completed: 'Что показываем, когда обмен доступен' });
  assert.deepEqual(out.progress.labels, { 'conditions.OPENBA.titles.1': 'Стимул за оборот' });
  assert.equal('name' in out, false);
  assert.equal('limits' in out, false);
});

test('legacyFromNameLayout: пустой payload и чужие ключи — пустой вид', () => {
  assert.deepEqual(legacyFromNameLayout(undefined, SCREENS), {});
  assert.deepEqual(legacyFromNameLayout({ v: 1, labels: { nomatter: 'текст' } }, SCREENS), {});
});

// ── A7: замер объёма типового payload (NFR-3) ───────────────────────────────────────────────────

test('A7 замер: вид типового документа (10 экранов × 300 узлов) укладывается в бюджет NFR-3', async (t) => {
  // форма как у реальных документов: экран → группа → поля, то есть относительные пути из двух сегментов
  const big: JsonObject = {};
  for (let s = 0; s < 10; s++) {
    const screen: JsonObject = {};
    for (let g = 0; g < 6; g++) {
      const group: JsonObject = {};
      for (let f = 0; f < 5; f++) group[`field${s}_${g}_${f}`] = `значение ${s}-${g}-${f}`;
      screen[`group${g}`] = group;
    }
    big[`screen${s}`] = screen;
  }
  const screens: ScreenDef[] = Object.keys(big).map((id) => ({ id, label: id, keys: [id], group: false }));

  const stored: Record<string, unknown> = {};
  for (const [id, value] of Object.entries(big)) {
    const groups = Object.keys(value as JsonObject);
    const fields = groups.flatMap((g) => Object.keys((value as JsonObject)[g] as JsonObject).map((f) => `${g}.${f}`));
    stored[id] = {
      // подписи у 60% узлов (~30 симв.), пояснения у 20% (~85 симв.) — как в реальных промоакциях
      labels: Object.fromEntries(fields.filter((_, i) => i % 5 < 3).map((k) => [k, 'Своё название параметра экрана'])),
      hints: Object.fromEntries(
        fields.filter((_, i) => i % 5 === 0).map((k) => [k, 'Пояснение к параметру: что сюда попадает и на что влияет в приложении']),
      ),
      // переставлено по два блока на экран
      order: { '': [...groups.slice(2), ...groups.slice(0, 2)], group0: ['field0_0_3', 'field0_0_0', 'field0_0_1', 'field0_0_2', 'field0_0_4'] },
    };
  }
  const bytes = new TextEncoder().encode(JSON.stringify({ v: 2, screens: normalizeScreenViews({ v: 2, screens: stored }, screens, big) })).length;
  await t.diagnostic(`payload вида 10 экранов × 300 узлов = ${(bytes / 1024).toFixed(1)} КиB`);
  assert.ok(bytes <= LAYOUT_PAYLOAD_MAX_BYTES, `${(bytes / 1024).toFixed(1)} КиB > бюджета NFR-3 (32 КиB)`);
});

test('A7 замер: квот записей Д-6 недостаточно — потолок надо мерить в байтах (FR-11)', () => {
  // экран, собранный ровно по потолкам Д-6: 128 подписей, 128 пояснений, 32 шаблона, 64 узла по 64 ключа
  const labels = Object.fromEntries(Array.from({ length: SCREEN_LABELS_MAX }, (_, i) => [`field${i}`, 'х'.repeat(60)]));
  const hints = Object.fromEntries(Array.from({ length: SCREEN_HINTS_MAX }, (_, i) => [`field${i}`, 'х'.repeat(160)]));
  const templates = Object.fromEntries(Array.from({ length: SCREEN_TEMPLATES_MAX }, (_, i) => [`arr${i}`, `стимул {n} ${'х'.repeat(40)}`]));
  const order = Object.fromEntries(
    Array.from({ length: SCREEN_ORDER_NODES_MAX }, (_, n) => [`node${n}`, Array.from({ length: SCREEN_ORDER_KEYS_MAX }, (_, k) => `key${k}`)]),
  );
  const bytes = new TextEncoder().encode(JSON.stringify({ v: 2, screens: { checkReward: { labels, hints, templates, order } } })).length;
  // вывод: «максимальный по Д-6 экран» вдвое больше жёсткого потолка payload → гейт обязан быть побайтовым
  assert.ok(bytes > SCREENS_PAYLOAD_MAX_BYTES, `${bytes} байт не превышают потолок payload — проверка квоты по числу записей бессмысленна`);
});

// ── C-фаза: хелперы рендера и маршрутизации дропа (§5.2, §5.3, Д-16) ────────────────────────────

const ORDINARY = SCREENS.find((s) => s.id === 'checkReward');
const GROUPED = SCREENS.find((s) => s.id === 'name');

test('viewOrderKeyAllowed: пустой путь — только обычный экран; индекс и корень экрана — нет (Д-11, Д-16)', () => {
  assert.equal(viewOrderKeyAllowed(ORDINARY, ''), true);
  assert.equal(viewOrderKeyAllowed(ORDINARY, 'completed.button'), true);
  // порядок детей бывает только у объекта: индекс в ключе — это порядок данных (Д-11)
  assert.equal(viewOrderKeyAllowed(ORDINARY, 'titles.0'), false);
  assert.equal(viewOrderKeyAllowed(ORDINARY, SCREEN_ROOT_KEY), false);
  // «сборный» экран: порядок верхнего уровня задают разделы макета `name`, `order['']` сервер снимает
  assert.equal(viewOrderKeyAllowed(GROUPED, ''), false);
  assert.equal(viewOrderKeyAllowed(GROUPED, 'limits'), true);
  assert.equal(viewOrderKeyAllowed(undefined, ''), false);
});

test('viewTextKeyAllowed: индекс на конце разрешён, в середине — нет; у сборного экрана текстов вида нет (Д-20)', () => {
  assert.equal(viewTextKeyAllowed(ORDINARY, 'completed.title'), true);
  assert.equal(viewTextKeyAllowed(ORDINARY, 'titles.1'), true);
  assert.equal(viewTextKeyAllowed(ORDINARY, 'titles.0.text'), false);
  // корень экрана: пояснение §5.3 допускает, подпись корня запрещает canText в магазине вида
  assert.equal(viewTextKeyAllowed(ORDINARY, SCREEN_ROOT_KEY), true);
  // тексты сборного экрана живут в макете scope `name` (Д-4): своего карандаша там нет
  assert.equal(viewTextKeyAllowed(GROUPED, 'limits.maxAmount'), false);
});

test('applyViewOrder: за порядком идут новые ключи документа, мусор из порядка игнорируется', () => {
  assert.deepEqual(applyViewOrder(['a', 'b'], undefined), ['a', 'b']);
  assert.deepEqual(applyViewOrder(['a', 'b'], []), ['a', 'b']);
  assert.deepEqual(applyViewOrder(['a', 'b', 'c'], ['c', 'b']), ['c', 'b', 'a']);
  // ключа в документе нет — его правка устарела и в рендере не участвует (её снимет prune)
  assert.deepEqual(applyViewOrder(['a', 'b'], ['ghost', 'b']), ['b', 'a']);
  // весь список устарел → порядок документа как есть
  assert.deepEqual(applyViewOrder(['a', 'b'], ['ghost']), ['a', 'b']);
});

test('moveInViewKeys: новый список порядка детей вместо правки ключей JSON (Д-16, FR-3)', () => {
  // вставка перед целью и после неё — тот же сдвиг, что `immutableReorder` сделал бы с ключами
  assert.deepEqual(moveInViewKeys(['a', 'b', 'c'], 'a', 'c', false), ['b', 'a', 'c']);
  assert.deepEqual(moveInViewKeys(['a', 'b', 'c'], 'c', 'a', true), ['a', 'c', 'b']);
  // дроп «на себя» и уже соседнее положение: правки нет → записи вида не появляется
  assert.equal(moveInViewKeys(['a', 'b', 'c'], 'b', 'b', true), null);
  assert.equal(moveInViewKeys(['a', 'b', 'c'], 'b', 'c', false), null);
  assert.equal(moveInViewKeys(['a', 'b', 'c'], 'a', 'ghost', false), null);
  // список длиннее потолка Д-6 не записываем
  const long = Array.from({ length: SCREEN_ORDER_KEYS_MAX + 1 }, (_, i) => `k${i}`);
  assert.equal(moveInViewKeys(long, 'k0', `k${SCREEN_ORDER_KEYS_MAX}`, true), null);
});

test('itemTitleOf: точечная подпись → шаблон с {n} (отсчёт от 1) → служебное k[i] (§5.3, Д-18)', () => {
  assert.equal(itemTitleOf({ own: 'Ступень', template: 'Титул {n}', index: 2, keyName: 'titles' }), 'Ступень');
  assert.equal(itemTitleOf({ template: 'Титул {n}', index: 0, keyName: 'titles' }), 'Титул 1');
  assert.equal(itemTitleOf({ template: '{n} из {n}', index: 3, keyName: 'titles' }), '4 из 4');
  assert.equal(itemTitleOf({ own: '   ', template: '', index: 1, keyName: 'titles' }), 'titles[1]');
});

test('screensPayloadOf: PUT отдаёт только diff — пустые экраны и слоты в payload не попадают', () => {
  const views: ScreenViews = {
    checkReward: v({ labels: { 'completed.title': 'Заголовок' } }),
    progress: v({}),
    name: v({ hints: { limits: 'Пояснение' } }),
  };
  assert.deepEqual(screensPayloadOf(views), {
    v: 2,
    screens: { checkReward: { labels: { 'completed.title': 'Заголовок' } }, name: { hints: { limits: 'Пояснение' } } },
  });
  assert.deepEqual(screensPayloadOf({ checkReward: v({}) }), { v: 2, screens: {} });
});

test('mergeStoredScreenViews: слои сильнее→слабее, экран целиком из первого слоя, где он есть (FR-5)', () => {
  const own = { v: 2, screens: { checkReward: { labels: { 'completed.title': 'своя' } } } };
  const global = {
    v: 2,
    screens: { checkReward: { labels: { 'completed.title': 'глобальная' } }, progress: { hints: { '@': 'из глобального' } } },
  };
  const merged = mergeStoredScreenViews(own, null, global);
  assert.deepEqual(merged.screens.checkReward, { labels: { 'completed.title': 'своя' } });
  // экрана нет в сильных слоях → берётся из слабого; невалидный слой просто пропущен
  assert.deepEqual(merged.screens.progress, { hints: { '@': 'из глобального' } });
  // голодная карта экранов (localStorage/черновик) читается так же, как `{ v: 2, screens }`
  assert.deepEqual(mergeStoredScreenViews({ checkReward: { labels: { a: 'x' } } }).screens.checkReward, { labels: { a: 'x' } });
});

test('pruneScreenViews: сохраняет подзаголовок (hints["@"]) у пустого экрана без ключа в doc', () => {
  const emptyScreen: ScreenDef = { id: 'customScreen', label: 'Новый экран', keys: [], group: false };
  const { views, removed } = pruneScreenViews({}, [emptyScreen], {
    customScreen: v({ hints: { [SCREEN_ROOT_KEY]: 'Подзаголовок пустого экрана', ghostField: 'Удалить' } }),
  });
  assert.deepEqual(views.customScreen?.hints, { [SCREEN_ROOT_KEY]: 'Подзаголовок пустого экрана' });
  assert.equal(removed.length, 1);
  assert.equal(removed[0]?.key, 'ghostField');
});



