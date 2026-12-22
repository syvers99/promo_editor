import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIELD_LABEL_MAX,
  LAYOUT_PAYLOAD_MAX_BYTES,
  LAYOUT_SCOPES,
  NAME_LAYOUT_SCOPE,
  OVERVIEW_LAYOUT_SCOPE,
  PARAMS_LAYOUT_SCOPE,
  PROMOTION_LAYOUTS_BODY_MAX_BYTES,
  SCREENS_LAYOUT_SCOPE,
  SCREENS_PAYLOAD_MAX_BYTES,
  SCREEN_LABELS_MAX,
  SCREEN_NODE_KEY_MAX,
  SCREEN_ORDER_KEYS_MAX,
  SECTION_TITLE_MAX,
  decodeStoredLayout,
  overviewLayoutSchema,
  parseLayoutPut,
  payloadMaxBytesForScope,
  promotionLayoutsGetSchema,
  promotionLayoutsPutSchema,
  resolveLayoutFor,
  screensPayloadSchema,
  toLayoutFieldErrors,
} from '../layoutSchema.ts';

const section = (id: string) => ({ id, title: `Раздел ${id}`, keys: ['a'] });

test('overviewLayoutSchema: пустые labels валидны (промо без своих имён)', () => {
  const parsed = overviewLayoutSchema.safeParse({ v: 1, labels: {} });
  assert.ok(parsed.success);
});

test('overviewLayoutSchema: unknown-версия и не-объект — отказ', () => {
  assert.equal(overviewLayoutSchema.safeParse({ v: 2, labels: {} }).success, false);
  assert.equal(overviewLayoutSchema.safeParse({ labels: {} }).success, false);
});

test('overviewLayoutSchema: больше 64 записей — отказ', () => {
  const labels: Record<string, string> = {};
  for (let i = 0; i < 65; i++) labels[`key${i}`] = `Имя ${i}`;
  assert.equal(overviewLayoutSchema.safeParse({ v: 1, labels }).success, false);
  // 64 записи — ровно потолок
  const ok = { v: 1 as const, labels: Object.fromEntries(Object.entries(labels).slice(0, 64)) };
  assert.ok(overviewLayoutSchema.safeParse(ok).success);
});

test('overviewLayoutSchema: подпись длиннее SECTION_TITLE_MAX — отказ', () => {
  const long = 'а'.repeat(SECTION_TITLE_MAX + 1);
  assert.equal(overviewLayoutSchema.safeParse({ v: 1, labels: { limits: long } }).success, false);
  assert.ok(overviewLayoutSchema.safeParse({ v: 1, labels: { limits: 'а'.repeat(SECTION_TITLE_MAX) } }).success);
});

test('overviewLayoutSchema: пустая подпись и лишние ключи — отказ', () => {
  assert.equal(overviewLayoutSchema.safeParse({ v: 1, labels: { limits: '' } }).success, false);
  assert.equal(overviewLayoutSchema.safeParse({ v: 1, labels: {}, extra: 1 }).success, false);
});

test('promotionLayoutsPutSchema: пустой layouts валиден, все три scope — валидны', () => {
  assert.ok(promotionLayoutsPutSchema.safeParse({ layouts: {} }).success);
  assert.ok(
    promotionLayoutsPutSchema.safeParse({
      layouts: {
        params: { v: 1, sections: [section('main')] },
        name: { v: 1, sections: [section('name')] },
        overview: { v: 1, labels: { limits: 'Лимиты' } },
      },
    }).success,
  );
});

test('promotionLayoutsPutSchema: лишний ключ в layouts и внутри payload — отказ (AC-9)', () => {
  assert.equal(promotionLayoutsPutSchema.safeParse({ layouts: { params: {}, хак: 1 } }).success, false);
  assert.equal(
    promotionLayoutsPutSchema.safeParse({ layouts: { overview: { v: 1, labels: {}, v2: true } } }).success,
    false,
  );
});

test('promotionLayoutsPutSchema: v:2 и не-массив sections — отказ (AC-9)', () => {
  assert.equal(promotionLayoutsPutSchema.safeParse({ layouts: { params: { v: 2, sections: [] } } }).success, false);
  assert.equal(promotionLayoutsPutSchema.safeParse({ layouts: { params: { v: 1, sections: 'нет' } } }).success, false);
});

test('LAYOUT_SCOPES: глобальный scope Обзора добавлен в белый список', () => {
  assert.ok(LAYOUT_SCOPES.includes(OVERVIEW_LAYOUT_SCOPE));
});

test('resolveLayoutFor: своя строка важнее глобальной, без своей — глобальная, без обеих — null', () => {
  const own = { payload: { v: 1 as const, labels: { a: 'Своё' } }, updatedAt: 'now' };
  const global = { payload: { v: 1 as const, labels: { a: 'Глобальное' } }, rev: 7 };
  const resolved = resolveLayoutFor(own, global);
  assert.deepEqual(resolved, { payload: own.payload, rev: 0 }); // своего rev нет — Д-6
  assert.equal(resolveLayoutFor(undefined, global), global);
  assert.equal(resolveLayoutFor(undefined, null), null);
});

// ── B3/B4: payload v2 вида экранов и гранулярные отказы (ТЗ §6.1, §8.1, SV-07) ─────────────────

/** Тело `PUT per-promo` с одним scope `screens` — как его присылает редактор. */
const screensBody = (screens: unknown) => ({ layouts: { screens: { v: 2, screens } } });

/** Поля отказа разбора тела PUT: ровно то, что уйдёт клиенту в `400 {error, fields}`. */
function fieldsOf(body: unknown): Record<string, string> {
  const parsed = promotionLayoutsPutSchema.safeParse(body);
  assert.ok(!parsed.success, 'ожидался отказ схемы');
  return toLayoutFieldErrors(parsed.error);
}

test('screensPayloadSchema: пример из ТЗ §6.1 валиден', () => {
  assert.ok(
    screensPayloadSchema.safeParse({
      v: 2,
      screens: {
        checkReward: {
          labels: { secondDescription: 'Описание на экране обмена' },
          hints: { completed: 'Что показываем, когда обмен уже доступен' },
          order: { '': ['secondDescription', 'isTaxAccounting', 'completed'], completed: ['title', 'button'] },
        },
        progress: {
          templates: { 'conditions.OPENBA.titles': 'Стимул №{n}' },
          labels: { 'conditions.OPENBA.titles.2': 'Стимул за оборот' },
        },
      },
    }).success,
  );
});

test('screensPayloadSchema: v:1, не-объект, лишний слот экрана и пустой id — отказ', () => {
  assert.equal(screensPayloadSchema.safeParse({ v: 1, screens: {} }).success, false);
  assert.equal(screensPayloadSchema.safeParse({ screens: {} }).success, false);
  assert.equal(screensPayloadSchema.safeParse({ v: 2, screens: { a: { collapsed: {} } } }).success, false);
  assert.equal(screensPayloadSchema.safeParse({ v: 2, screens: { '': {} } }).success, false);
});

test('screensPayloadSchema: индекс на конце пути можно, в середине — нельзя (Д-18, Д-20)', () => {
  assert.ok(screensPayloadSchema.safeParse({ v: 2, screens: { s: { labels: { 'titles.0': 'Элемент' } } } }).success);
  assert.ok(screensPayloadSchema.safeParse({ v: 2, screens: { s: { labels: { '7': 'Элемент корневого массива' } } } }).success);
  assert.equal(screensPayloadSchema.safeParse({ v: 2, screens: { s: { labels: { 'titles.0.text': 'Нельзя' } } } }).success, false);
});

test('screensPayloadSchema: потолок длины ключа узла — SCREEN_NODE_KEY_MAX (Д-6)', () => {
  const ok = 'a'.repeat(SCREEN_NODE_KEY_MAX);
  assert.ok(screensPayloadSchema.safeParse({ v: 2, screens: { s: { hints: { [ok]: 'Пояснение' } } } }).success);
  assert.equal(screensPayloadSchema.safeParse({ v: 2, screens: { s: { hints: { [`${ok}x`]: 'Пояснение' } } } }).success, false);
});

test('screensPayloadSchema: квота подписей называет лишние записи, а не весь map (§8.1)', () => {
  const labels = Object.fromEntries(Array.from({ length: SCREEN_LABELS_MAX + 2 }, (_, i) => [`f${i}`, `Имя ${i}`]));
  const fields = fieldsOf(screensBody({ checkReward: { labels } }));
  const [key, message] = Object.entries(fields)[0];
  assert.equal(key, 'screens.checkReward.labels');
  assert.match(message, new RegExp(`Не больше ${SCREEN_LABELS_MAX} записей в labels экрана`));
  // виновники перечислены: оператор знает, какую запись снимать (FR-10), а не «весь payload плохой»
  assert.match(message, /f128, f129/);
});

test('screensPayloadSchema: шаблон без {n} и путь шаблона с индексом — отказ (Д-18)', () => {
  assert.ok(screensPayloadSchema.safeParse({ v: 2, screens: { s: { templates: { titles: 'Стимул №{n}' } } } }).success);
  const noPlaceholder = fieldsOf(screensBody({ s: { templates: { titles: 'Стимул' } } }));
  assert.deepEqual(Object.keys(noPlaceholder), ['screens.s.templates.titles']);
  assert.match(noPlaceholder['screens.s.templates.titles'], /плейсхолдер/);
  assert.equal(screensPayloadSchema.safeParse({ v: 2, screens: { s: { templates: { 'titles.0': '№{n}' } } } }).success, false);
});

test('screensPayloadSchema: порядок — пустой ключ можно, индекс и пустой список нельзя (Д-11)', () => {
  assert.ok(screensPayloadSchema.safeParse({ v: 2, screens: { s: { order: { '': ['a', 'b'] } } } }).success);
  assert.equal(screensPayloadSchema.safeParse({ v: 2, screens: { s: { order: { 'titles.0': ['a'] } } } }).success, false);
  assert.equal(screensPayloadSchema.safeParse({ v: 2, screens: { s: { order: { '': [] } } } }).success, false);
  const wide = Array.from({ length: SCREEN_ORDER_KEYS_MAX + 1 }, (_, i) => `c${i}`);
  assert.equal(screensPayloadSchema.safeParse({ v: 2, screens: { s: { order: { '': wide } } } }).success, false);
});

test('promotionLayouts*: scope screens принят в PUT и GET, чужая форма отклонена', () => {
  assert.ok(promotionLayoutsPutSchema.safeParse(screensBody({ checkReward: { labels: { a: 'А' } } })).success);
  assert.equal(promotionLayoutsPutSchema.safeParse({ layouts: { screens: { v: 1, sections: [] } } }).success, false);
  assert.equal(promotionLayoutsPutSchema.safeParse({ layouts: { screens: { v: 2, screens: {} }, хак: 1 } }).success, false);
  assert.ok(
    promotionLayoutsGetSchema.safeParse({
      layouts: { screens: { payload: { v: 2, screens: { checkReward: { labels: { a: 'А' } } } }, updatedAt: '2026-11-27T00:00:00Z' } },
    }).success,
  );
  assert.equal(
    promotionLayoutsGetSchema.safeParse({ layouts: { screens: { payload: { v: 1, screens: {} }, updatedAt: 'x' } } }).success,
    false,
  );
});

test('SV-07: одна слишком длинная подпись названа записью, а не fields.labels', () => {
  const long = 'а'.repeat(FIELD_LABEL_MAX + 1);
  const fields = fieldsOf(screensBody({ checkReward: { labels: { 'progress.conditions.OPENBA.titles': long } } }));
  assert.deepEqual(Object.keys(fields), ['screens.checkReward.labels.progress.conditions.OPENBA.titles']);
  assert.match(fields['screens.checkReward.labels.progress.conditions.OPENBA.titles'], /Не длиннее 60 символов/);
});

test('B4: битый ключ записи и лишнее поле строки экрана получают полный путь и внятную причину', () => {
  const badKey = fieldsOf(screensBody({ checkReward: { labels: { 'bad key!': 'Имя' } } }));
  assert.deepEqual(Object.keys(badKey), ['screens.checkReward.labels.bad key!']);
  assert.match(badKey['screens.checkReward.labels.bad key!'], /Некорректный ключ записи/);

  const extraSlot = fieldsOf(screensBody({ checkReward: { labels: {}, hints: {}, collapsed: {} } }));
  assert.equal(extraSlot['screens.checkReward.collapsed'], 'Лишнее поле: collapsed');
});

test('B4: ключ ошибки не содержит конверта тела, а лишнее поле строки экрана названо по имени', () => {
  // лишний ключ внутри строки экрана: путь начинается со scope'а, без префикса `layouts.`
  assert.equal(fieldsOf(screensBody({ checkReward: { labels: {}, v: 3 } }))['screens.checkReward.v'], 'Лишнее поле: v');
  // лишнее поле верхнего уровня тела — по имени (прежнее поведение роутов сохранено)
  assert.equal(fieldsOf({ layouts: {}, хак: 1 })['хак'], 'Лишнее поле: хак');
});

test('Д-6/§8.3: whitelist scope’ов и зависящий от scope потолок payload', () => {
  assert.ok(LAYOUT_SCOPES.includes(SCREENS_LAYOUT_SCOPE));
  assert.deepEqual([...LAYOUT_SCOPES], [PARAMS_LAYOUT_SCOPE, NAME_LAYOUT_SCOPE, OVERVIEW_LAYOUT_SCOPE, SCREENS_LAYOUT_SCOPE]);
  assert.equal(payloadMaxBytesForScope(SCREENS_LAYOUT_SCOPE), SCREENS_PAYLOAD_MAX_BYTES);
  assert.equal(payloadMaxBytesForScope(PARAMS_LAYOUT_SCOPE), LAYOUT_PAYLOAD_MAX_BYTES);
  assert.equal(PROMOTION_LAYOUTS_BODY_MAX_BYTES, SCREENS_PAYLOAD_MAX_BYTES * 4);
});

test('§8.3: тело PUT каждого глобального scope’а проверяется своей схемой и своим rev', () => {
  const screensPayload = { v: 2, screens: { checkReward: { labels: { a: 'А' } } } };
  assert.deepEqual(parseLayoutPut(SCREENS_LAYOUT_SCOPE, { payload: screensPayload, rev: 4 }), { ok: true, payload: screensPayload, rev: 4 });
  // макетный payload в scope экранов и наоборот — отказ: подмена формы не должна писаться в строку
  assert.equal(parseLayoutPut(SCREENS_LAYOUT_SCOPE, { payload: { v: 1, sections: [section('a')] }, rev: 0 }).ok, false);
  assert.equal(parseLayoutPut(PARAMS_LAYOUT_SCOPE, { payload: screensPayload, rev: 0 }).ok, false);
  assert.equal(parseLayoutPut(OVERVIEW_LAYOUT_SCOPE, { payload: { v: 1, labels: { limits: 'Лимиты' } }, rev: 2 }).ok, true);
  // rev обязателен и целой: 0 — «строки на сервере нет»
  assert.equal(parseLayoutPut(SCREENS_LAYOUT_SCOPE, { payload: screensPayload, rev: 1.5 }).ok, false);
  const badRev = parseLayoutPut(SCREENS_LAYOUT_SCOPE, { payload: screensPayload, rev: -1 });
  assert.ok(!badRev.ok);
  assert.equal(toLayoutFieldErrors(badRev.error)['rev'], 'Не меньше 0');
});

test('§8.2: битая строка вида декодируется как «настроек нет» с разным текстом отказа', () => {
  assert.deepEqual(decodeStoredLayout(SCREENS_LAYOUT_SCOPE, '{"v":2,"screens":{}}'), { kind: 'ok', payload: { v: 2, screens: {} } });
  assert.equal(decodeStoredLayout(SCREENS_LAYOUT_SCOPE, '{битый').kind, 'bad-json');
  assert.equal(decodeStoredLayout(SCREENS_LAYOUT_SCOPE, '{"v":1,"screens":{}}').kind, 'bad-payload');
  assert.equal(decodeStoredLayout(NAME_LAYOUT_SCOPE, '{"v":2,"screens":{}}').kind, 'bad-payload');
});

// ── строки `promotion_layouts`: scope хранится БЕЗ префикса `promo-editor:` (§8.2) ──────────────

/** Строка вида экранов ровно в той форме, что лежит в `promotion_layouts.scope='screens'`. */
const promoScreensRow = {
  v: 2,
  screens: {
    progress: {
      labels: { title: 'Заголовок экрана', 'conditions.DEPOSIT.value.vip': 'Сегмент VIP' },
      hints: { '@': 'Пошаговые условия промоакции' },
      order: { '': ['title', 'conditions'] },
    },
  },
};

test('decodeStoredLayout понимает scope’ы обеих таблиц: и `promo-editor:screens`, и `screens`', () => {
  // GET per-promo передаёт scope из CHECK таблицы (`overview`, `screens`); с префиксной сверкой эти
  // строки уходили в макетную ветку, получали bad-payload и молча исчезали из ответа
  assert.deepEqual(decodeStoredLayout('overview', '{"v":1,"labels":{"progress":"Прогресс"}}'), {
    kind: 'ok',
    payload: { v: 1, labels: { progress: 'Прогресс' } },
  });
  assert.equal(decodeStoredLayout('screens', JSON.stringify(promoScreensRow)).kind, 'ok');
  assert.equal(decodeStoredLayout('params', JSON.stringify({ v: 1, sections: [section('main')] })).kind, 'ok');
  assert.equal(decodeStoredLayout('name', JSON.stringify({ v: 1, sections: [section('main')] })).kind, 'ok');
});

test('Голое имя scope’а не отменяет проверку формы payload — подмена формы по-прежнему отказывает', () => {
  assert.equal(decodeStoredLayout('screens', JSON.stringify({ v: 1, sections: [section('main')] })).kind, 'bad-payload');
  assert.equal(decodeStoredLayout('overview', JSON.stringify(promoScreensRow)).kind, 'bad-payload');
  assert.equal(decodeStoredLayout('params', JSON.stringify(promoScreensRow)).kind, 'bad-payload');
  assert.equal(decodeStoredLayout('name', '{битый').kind, 'bad-json');
});

test('Ответ GET promoакции распознаётся клиентом целиком: все четыре scope’а в макете', () => {
  // тело собирает route.ts: scope → {payload, updatedAt}; до правки screens и overview в него не попадали
  const parsed = promotionLayoutsGetSchema.safeParse({
    layouts: {
      params: { payload: { v: 1, sections: [section('main')] }, updatedAt: '2026-11-29T00:00:00Z' },
      name: { payload: { v: 1, sections: [section('main')] }, updatedAt: '2026-11-29T00:00:00Z' },
      overview: { payload: { v: 1, labels: { progress: 'Прогресс' } }, updatedAt: '2026-11-29T00:00:00Z' },
      screens: { payload: promoScreensRow, updatedAt: '2026-11-29T00:00:00Z' },
    },
  });
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues));
  assert.deepEqual(Object.keys(parsed.data.layouts).sort(), ['name', 'overview', 'params', 'screens']);
});

test('Потолок payload и тело PUT одинаковы для обоих написаний имени scope’а', () => {
  assert.equal(payloadMaxBytesForScope('screens'), SCREENS_PAYLOAD_MAX_BYTES);
  assert.equal(payloadMaxBytesForScope('overview'), LAYOUT_PAYLOAD_MAX_BYTES);
  const body = { payload: { v: 1, labels: { limits: 'Лимиты' } }, rev: 2 };
  const ok = { ok: true, payload: body.payload, rev: 2 };
  assert.deepEqual(parseLayoutPut('overview', body), ok);
  assert.deepEqual(parseLayoutPut(OVERVIEW_LAYOUT_SCOPE, body), ok);
  assert.equal(parseLayoutPut('screens', { payload: body.payload, rev: 0 }).ok, false);
});
