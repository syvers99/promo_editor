import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCREEN_HINTS_MAX,
  SCREEN_LABELS_MAX,
  SCREEN_ORDER_KEYS_MAX,
  SCREEN_ORDER_NODES_MAX,
  SCREENS_PAYLOAD_MAX_BYTES,
  SCREEN_TEMPLATES_MAX,
} from '../layoutSchema.ts';
import { type ScreenViews } from '../screenViews.ts';
import {
  checkScreensQuota,
  computeViewChip,
  countMapDiff,
  diffScreenViews,
  VIEW_LOCAL_BANNER,
  VIEW_LOCAL_TEXT,
  viewGuardText,
  viewRecordOverflow,
} from '../viewStatus.ts';

const screensWith = (n: number, slot: 'labels' | 'hints' | 'templates'): ScreenViews => {
  const map = Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, `текст ${i}`]));
  const view: ScreenViews[string] = { labels: {}, hints: {}, templates: {}, order: {} };
  view[slot] = map;
  return { s: view };
};

test('checkScreensQuota: корректный payload без нарушений', () => {
  const r = checkScreensQuota({ v: 2, screens: { s: { labels: { a: 'A' }, hints: { b: 'B' }, templates: { t: 'Стимул {n}' }, order: { '': ['a', 'b'] } } } });
  assert.deepEqual(r.violations, []);
  assert.equal(r.overCount, 0);
});

test('checkScreensQuota: превышение карт записей считает «сверх» и путь формы §8.1', () => {
  const r = checkScreensQuota({
    v: 2,
    screens: {
      s: {
        labels: Object.fromEntries(Array.from({ length: SCREEN_LABELS_MAX + 3 }, (_, i) => [`k${i}`, 'x'])) ,
        hints: Object.fromEntries(Array.from({ length: SCREEN_HINTS_MAX + 1 }, (_, i) => [`k${i}`, 'x'])),
      },
    },
  });
  assert.equal(r.overCount, 4);
  const paths = r.violations.map((v) => v.path);
  assert.ok(paths.includes(`screens.s.labels`));
  assert.ok(paths.includes(`screens.s.hints`));
});

test('checkScreensQuota: списки порядка — узлы и ключи в списке', () => {
  const orderNodes: Record<string, string[]> = {};
  for (let i = 0; i <= SCREEN_ORDER_NODES_MAX; i++) orderNodes[`p${i}`] = ['a'];
  const r1 = checkScreensQuota({ v: 2, screens: { s: { order: orderNodes } } });
  assert.equal(r1.violations.some((v) => v.path === 'screens.s.order'), true);

  const r2 = checkScreensQuota({ v: 2, screens: { s: { order: { p: Array.from({ length: SCREEN_ORDER_KEYS_MAX + 1 }, (_, i) => `k${i}`) } } } });
  assert.equal(r2.violations.some((v) => v.path === `screens.s.order.p`), true);
});

test('checkScreensQuota: битые ключи, длинные тексты и шаблон без {n}', () => {
  const longKey = 'x'.repeat(200);
  const r = checkScreensQuota({
    v: 2,
    screens: {
      s: {
        labels: { [longKey]: 'A', ok: 'y'.repeat(200) },
        templates: { arr: 'Без плейсхолдера' },
      },
    },
  });
  assert.ok(r.violations.some((v) => v.path === `screens.s.labels.${longKey}`));
  assert.ok(r.violations.some((v) => v.reason.includes('длиннее')));
  assert.ok(r.violations.some((v) => v.path === 'screens.s.templates.arr' && v.reason.includes('{n}')));
});

test('checkScreensQuota: payload свыше 64 КиB ловится по байтам, а не по числу записей (урок A7)', () => {
  // каждая запись в лимите по длине, но суммарный payload большой
  const labels: Record<string, string> = {};
  let i = 0;
  while (JSON.stringify({ v: 2, screens: { s: { labels } } }).length < SCREENS_PAYLOAD_MAX_BYTES) {
    labels[`screenNodeKey${i}`] = 'д'.repeat(150);
    i += 1;
  }
  const r = checkScreensQuota({ v: 2, screens: { s: { labels } } });
  assert.ok(r.bytes > SCREENS_PAYLOAD_MAX_BYTES);
  assert.ok(r.violations.some((v) => v.path === 'screens' && v.reason.includes('КиB')));
});

test('viewRecordOverflow: новая запись при полном map отказывает, замена и снятие — нет', () => {
  const full = screensWith(SCREEN_LABELS_MAX, 'labels') as ScreenViews;
  assert.match(viewRecordOverflow(full, 's', 'labels', 'new') ?? '', /лимит вида/);
  assert.equal(viewRecordOverflow(full, 's', 'labels', 'k0'), null); // замена существующей
  assert.equal(viewRecordOverflow(full, 's', 'hints', 'new'), null); // другой слот пуст
  assert.equal(viewRecordOverflow({}, 's', 'templates', 'arr'), null);
  const tplFull = screensWith(SCREEN_TEMPLATES_MAX, 'templates');
  assert.notEqual(viewRecordOverflow(tplFull, 's', 'templates', 'arr2'), null);
});

test('diffScreenViews: считает изменённые/добавленные/снятые записи по всем картам и порядкам', () => {
  const base: ScreenViews = { a: { labels: { x: 'X', y: 'Y' }, hints: { h: 'H' }, templates: {}, order: { '': ['x', 'y'] } } };
  const next: ScreenViews = { a: { labels: { x: 'X2' }, hints: { h: 'H', g: 'G' }, templates: { t: 'T{n}' }, order: { '': ['y', 'x'] } } };
  const d = diffScreenViews(base, next);
  // labels: x изменился, y снят → 2; hints: та же + добавлена g → 1; order: список изменился → 1
  assert.deepEqual(d, { labels: 2, hints: 1, orders: 1, templates: 1 });
});

test('countMapDiff: символическое сравнение словарей имён «Обзора»', () => {
  assert.equal(countMapDiff({ a: '1' }, { a: '1' }), 0);
  assert.equal(countMapDiff({ a: '1' }, { a: '2', b: '3' }), 2);
  assert.equal(countMapDiff({ a: '1', b: '2' }, {}), 2);
});

test('viewGuardText: текст §5.5 дословно; шаблоны называются только когда есть', () => {
  assert.equal(
    viewGuardText({ labels: 6, hints: 3, orders: 4, templates: 0 }),
    'Есть несохранённые настройки вида: подписей — 6, пояснений — 3, перестановок — 4. Выйти без сохранения?',
  );
  assert.match(viewGuardText({ labels: 1, hints: 0, orders: 0, templates: 2 }), /— шаблонов — 2/);
});

test('computeViewChip: приоритеты квота > error > conflict > saving > dirty > saved > clean', () => {
  const idle = (id: 'screens' | 'overview' | 'params' | 'name', state: 'idle' | 'saving' | 'saved' | 'error' | 'conflict', extra = {}) => ({ id, state, ...extra });
  const violations = [{ path: 'screens.s.labels', reason: 'подписей: 130, максимум 128' }];

  assert.equal(computeViewChip({ sources: [idle('screens', 'error')], dirty: true, n: 1, violations }).kind, 'quota');
  assert.equal(computeViewChip({ sources: [idle('screens', 'error', { reason: 'Нет соединения с сервером' }), idle('name', 'conflict')], dirty: true, n: 2, violations: [] }).kind, 'error');
  assert.equal(computeViewChip({ sources: [idle('params', 'conflict')], dirty: false, n: 0, violations: [] }).kind, 'conflict');
  assert.equal(computeViewChip({ sources: [idle('screens', 'saving')], dirty: true, n: 5, violations: [] }).kind, 'saving');
  assert.equal(computeViewChip({ sources: [idle('screens', 'saved')], dirty: true, n: 1, violations: [] }).kind, 'dirty');
  assert.equal(computeViewChip({ sources: [idle('screens', 'saved')], dirty: false, n: 0, violations: [] }).kind, 'saved');
  assert.equal(computeViewChip({ sources: [idle('screens', 'idle')], dirty: false, n: 0, violations: [] }).kind, 'clean');
});

test('computeViewChip: ошибка несёт причину и карту fields (§8.1), конфликт — список источников', () => {
  const chip = computeViewChip({
    sources: [{ id: 'screens', state: 'error', reason: 'Ошибка валидации', fields: { 'screens.a.labels.long.key': 'Текст длиннее 60 символов' } }],
    dirty: true,
    n: 3,
    violations: [],
  });
  assert.equal(chip.reason, 'Ошибка валидации');
  assert.deepEqual(chip.fields, { 'screens.a.labels.long.key': 'Текст длиннее 60 символов' });

  const conf = computeViewChip({
    sources: [{ id: 'params', state: 'conflict' }, { id: 'overview', state: 'conflict' }],
    dirty: false,
    n: 0,
    violations: [],
  });
  assert.deepEqual(conf.conflictIds, ['params', 'overview']);
});

// ── локальный режим: открыта не промоакция (§2.4, §7 решение №2) ────────────────────────────────

test('computeViewChip: вне промоакции пилюля терминальная — ни «сохранено», ни «сохраняем» (§2.4)', () => {
  const violations = [{ path: 'screens.s.labels', reason: 'подписей: 130, максимум 128' }];
  const local = (state: 'idle' | 'saving' | 'saved' | 'error' | 'conflict') =>
    computeViewChip({ sources: [{ id: 'screens', state }], dirty: true, n: 7, violations, localOnly: true });

  // PUT в глобальные scope выключен, поэтому серверных фаз здесь не бывает; квота считается по
  // payload'у и тоже молчит: правки на сервер не уходят, а оператору нужна одна честная пилюля
  for (const state of ['idle', 'saving', 'saved', 'error', 'conflict'] as const) {
    assert.equal(local(state).kind, 'local', `состояние «${state}» вне промоакции даёт терминальную пилюлю`);
  }
  // «локально» не означает «без правок»: счётчик остаётся для поп-овера «Сеанс» (§2.5)
  assert.equal(local('saving').n, 7);
});

test('computeViewChip: локальный режим включён только явно — обычные входы не изменились', () => {
  assert.equal(computeViewChip({ sources: [{ id: 'screens', state: 'saving' }], dirty: true, n: 1, violations: [], localOnly: false }).kind, 'saving');
  assert.equal(computeViewChip({ sources: [{ id: 'screens', state: 'idle' }], dirty: true, n: 1, violations: [] }).kind, 'dirty');
});

test('тексты локального режима дословны (§2.3, §6)', () => {
  assert.equal(VIEW_LOCAL_TEXT, 'вид только локально');
  assert.equal(
    VIEW_LOCAL_BANNER,
    'Настройки вида в новом документе не сохраняются: правки видны только вам и только в этом браузере.',
  );
});
