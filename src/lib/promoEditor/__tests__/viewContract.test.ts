import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPromotionPayload, emptyParams, promotionColumns } from '../payload.ts';
import { defaultDoc } from '../defaultSettings.ts';
import { applyViewOrder, moveInViewKeys, pruneScreenViews, screensPayloadOf, type ScreenViews } from '../screenViews.ts';
import { screenList } from '../fieldMeta.ts';
import type { ScreenDef } from '../types.ts';

/**
 * Регрессия контракта (фаза F, ТЗ §8.4, AC-13a/FR-18, AC-19): настройки вида — отдельный слой,
 * и тела POST/PATCH с `promotions.settings` обязаны оставаться бит-в-бит прежними. Клиентский
 * контур (редьюсер `state.ts`, effect-удаление Д-16) под `node --test` не импортируется из-за
 * `@/`-алиасов, поэтому здесь фиксируется чистый слой: форма payload и неизменность документа
 * функциями вида.

 * Снимок тела сверяется со списком колонок: новый ключ в `buildPromotionPayload` — это смена
 * контракта, и она обязана быть осознанной, а не побочным эффектом правки вида.
 */

const doc = () => defaultDoc();
const screensOf = (d = doc()): ScreenDef[] => screenList(d, {}, false);

/** Рабочий вид с правками во всех четырёх категориях на реальном документе. */
function dirtyViews(d = doc()): ScreenViews {
  const sc = screensOf(d).find((s) => s.id === 'checkReward');
  assert.ok(sc, 'экран checkReward есть в дефолтном документе');
  const child = sc.keys[0];
  return {
    checkReward: {
      labels: { [child]: 'Своя подпись' },
      hints: { [child]: 'Своё пояснение' },
      templates: {},
      order: { '': [...sc.keys].reverse() },
    },
  };
}

test('AC-13a/FR-18: тело POST/PATCH — снимок колонок, настроек вида в нём нет', () => {
  const d = doc();
  const body = buildPromotionPayload(emptyParams(), d);
  assert.deepEqual(
    Object.keys(body),
    ['type', 'name', 'description', 'channel', 'class', 'settings', 'active', 'auto_consent'],
  );
  // правки вида (подписи/пояснения/порядок/шаблоны) физически не могут попасть в тело:
  // `settings` — это JSON документа, а вида в списке колонок нет
  const views = dirtyViews(d);
  const viewJson = JSON.stringify(screensPayloadOf(views));
  const bodyText = JSON.stringify(buildPromotionPayload(emptyParams(), d));
  assert.ok(viewJson.includes('Своя подпись') && viewJson.includes('order'), 'фикстура вида непустая');
  assert.equal(bodyText.includes('Своя подпись'), false);
  assert.equal(bodyText.includes('Своё пояснение'), false);
});

test('AC-13a: settings = JSON документа бит-в-бит, порядок root-ключей не зависит от вида', () => {
  const d = doc();
  const rootKeys = Object.keys(d);
  const body = buildPromotionPayload(emptyParams(), d) as { settings: string };
  assert.equal(body.settings, JSON.stringify(d));
  // функции вида читают документ, но не правят его: ни одна из них не возвращает изменённый doc,
  // а порядок ключей — производная от самого `settings` (Д-16: effect порядка больше нет)
  pruneScreenViews(d, screensOf(d), dirtyViews(d));
  assert.equal(JSON.stringify(d), body.settings);
  assert.deepEqual(Object.keys(d), rootKeys);
});

test('AC-19: порядок отображения — отдельный список, порядок ключей документа он не меняет', () => {
  const keys = ['secondDescription', 'isTaxAccounting', 'completed'];
  const order = ['completed', 'secondDescription', 'isTaxAccounting'];
  // чтение: вид даёт другой порядок отображения…
  assert.deepEqual(applyViewOrder(keys, order), order);
  // …но исходный массив ключей (он же порядок JSON) остаётся нетронутым
  assert.deepEqual(keys, ['secondDescription', 'isTaxAccounting', 'completed']);
  // запись дропом: возвращается новый список, входной снова не тронут
  const moved = moveInViewKeys(keys, 'secondDescription', 'completed', true);
  assert.deepEqual(moved, ['isTaxAccounting', 'completed', 'secondDescription']);
  assert.deepEqual(keys, ['secondDescription', 'isTaxAccounting', 'completed']);
});

test('AC-19: payload вида содержит только записи вида — ключей колонок и значений settings нет', () => {
  const d = doc();
  const payload = screensPayloadOf(dirtyViews(d));
  assert.equal(payload.v, 2);
  for (const row of Object.values(payload.screens)) {
    for (const map of [row.labels ?? {}, row.hints ?? {}, row.templates ?? {}]) {
      for (const key of Object.keys(map)) assert.equal(key.includes('['), false, 'путь записи — точки, не индексы');
    }
    for (const [path, list] of Object.entries(row.order ?? {})) {
      assert.equal(/^\d+$/.test(path), false, 'порядок не привязан к индексу (Д-11)');
      assert.ok(Array.isArray(list));
    }
  }
});

test('AC-13a: экспорт JSON-панели «Параметры» — те же колонки, записей вида в нём нет', () => {
  const d = doc();
  const body = buildPromotionPayload(emptyParams(), d) as Record<string, unknown>;
  const columns = promotionColumns(emptyParams(), d) as Record<string, unknown>;
  const withoutSettings = { ...body };
  delete withoutSettings.settings;
  // «Параметры» = тело запроса без `settings`: своего ключа под вид (labels/hints/templates/order) тут появиться не откуда
  assert.deepEqual(Object.keys(columns).sort(), Object.keys(withoutSettings).sort());
  assert.equal('settings' in columns, false);
  const viewJson = JSON.stringify(screensPayloadOf(dirtyViews(d)));
  assert.ok(viewJson.includes('Своя подпись'), 'фикстура вида непустая');
  assert.equal(JSON.stringify(columns).includes('Своя подпись'), false);
  assert.equal(JSON.stringify(columns).includes('Своё пояснение'), false);
});

test('AC-19: полный проход вида по всем экранам не меняет документ (ни значений, ни порядка ключей)', () => {
  const d = doc();
  const snapshot = JSON.stringify(d);
  const screens = screensOf(d);
  let views: ScreenViews = {};
  for (const sc of screens) {
    if (!sc.keys.length) continue;
    views = {
      ...views,
      [sc.id]: {
        labels: { [sc.keys[0]]: `Подпись ${sc.id}` },
        hints: sc.keys[1] ? { [sc.keys[1]]: `Пояснение ${sc.id}` } : {},
        templates: {},
        // порядок — обратный к документному: если бы он применялся к doc, снимок бы разошёлся
        order: { '': [...sc.keys].reverse() },
      },
    };
  }
  const pruned = pruneScreenViews(d, screens, views);
  for (const sc of screens) {
    const list = pruned.views[sc.id]?.order[''];
    if (list) applyViewOrder(sc.keys, list);
  }
  assert.equal(JSON.stringify(d), snapshot, 'ни одна правка вида не правит документ и порядок его ключей (Д-16, AC-19)');
  assert.deepEqual(Object.keys(d), Object.keys(JSON.parse(snapshot)));
});
