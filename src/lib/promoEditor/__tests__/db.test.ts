import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  PromotionNotFoundError,
  createPromotion,
  deletePromotion,
  getEditorLayout,
  getPromotion,
  getPromotionLayouts,
  migratePromotionLayoutScopes,
  saveEditorLayout,
  updatePromotion,
  upsertPromotionLayouts,
} from '../../dbCore.ts';
import type { PromotionDocumentPayload } from '../../../types/index.ts';

/**
 * `getDb()` читает VIBE_DB_PATH лениво (при первом обращении к БД), импорт модуля
 * без побочного эффекта — достаточно задать переменную до первого теста: тесты пишут
 * во временный каталог, рабочий `data/applications.db` не трогаем.
 */
process.env.VIBE_DB_PATH = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-db-test-'));

const promo = () =>
  createPromotion({
    type: 'test',
    name: 'Тестовая промоакция',
    description: 'Для db.test',
    channel: 'app',
    settings: '{}',
    class: 'promo',
  });

/** count(*) по layout'ам напрямую: getPromotionLayouts при удалённой промо вернёт null, а не 0. */
function layoutCount(id: number): number {
  const db = new Database(path.join(process.env.VIBE_DB_PATH as string, 'applications.db'), { readonly: true });
  try {
    const row = db.prepare('SELECT count(*) AS n FROM promotion_layouts WHERE promotion_id = ?').get(id) as { n: number };
    return row.n;
  } finally {
    db.close();
  }
}

test('upsert: вставляет все scope и перезаписывает payload при повторе', () => {
  const { id } = promo();
  upsertPromotionLayouts(id, [
    { scope: 'params', payload: '{"v":1,"sections":[{"id":"a","title":"A","keys":[]}]}' },
    { scope: 'overview', payload: '{"v":1,"labels":{"limits":"Лимиты"}}' },
  ]);
  let rows = getPromotionLayouts(id);
  assert.ok(rows);
  assert.deepEqual(rows.map((r) => r.scope), ['overview', 'params']);
  assert.ok(rows.find((r) => r.scope === 'params')?.payload.includes('"A"'));

  // вторая итерация: params перезаписан, overview не тронут, новая строка не появилась
  upsertPromotionLayouts(id, [{ scope: 'params', payload: '{"v":1,"sections":[{"id":"b","title":"B","keys":[]}]}' }]);
  rows = getPromotionLayouts(id);
  assert.ok(rows);
  assert.equal(rows.length, 2);
  assert.ok(rows.find((r) => r.scope === 'params')?.payload.includes('"B"'));
  assert.ok(rows.find((r) => r.scope === 'overview')?.payload.includes('Лимиты'));
});

test('deletePromotion каскадом удаляет строки promotion_layouts (AC-6, FR-10)', () => {
  const { id } = promo();
  upsertPromotionLayouts(id, [
    { scope: 'params', payload: '{}' },
    { scope: 'name', payload: '{}' },
    { scope: 'overview', payload: '{}' },
  ]);
  assert.equal(layoutCount(id), 3);
  assert.ok(deletePromotion(id));
  assert.equal(layoutCount(id), 0);
  assert.equal(getPromotionLayouts(id), null);
});

test('getPromotionLayouts: null — промо нет, [] — промо есть, настроек нет', () => {
  assert.equal(getPromotionLayouts(999_999), null);
  const { id } = promo();
  assert.deepEqual(getPromotionLayouts(id), []);
});

test('upsert по несуществующему id бросает PromotionNotFoundError и не пишет строк', () => {
  assert.throws(
    () => upsertPromotionLayouts(999_999, [{ scope: 'params', payload: '{}' }]),
    PromotionNotFoundError,
  );
  assert.equal(layoutCount(999_999), 0);
});

test('scope screens проходит через штатный upsert/get (свежая схема уже его допускает)', () => {
  const { id } = promo();
  upsertPromotionLayouts(id, [{ scope: 'screens', payload: '{"v":2,"screens":{}}' }]);
  const rows = getPromotionLayouts(id);
  assert.deepEqual(rows?.map((r) => r.scope), ['screens']);
  assert.equal(rows?.[0].payload, '{"v":2,"screens":{}}');
});

// ── rev/409 глобального вида: коды 409 и «строки нет», которые отдаёт роут /api/ui-layout ───────

/**
 * Слой БД проверяется здесь, а не в роуте: сам роут импортирует `@/lib/db` с `server-only`
 * и под `node --test` не грузится, а ветку `rev` (409/missing) покрыть надо — она у нового
 * scope `promo-editor:screens` ровно та же (§8.3).
 */
test('saveEditorLayout: rev 0 вставляет, устаревший rev даёт conflict, удалённая строка — missing', () => {
  const scope = 'promo-editor:screens';
  assert.equal(saveEditorLayout(scope, 'shared', '{"v":2,"screens":{}}', 0), 'saved');
  assert.equal(getEditorLayout(scope)?.rev, 1);
  // повтор «новой строки», когда строка уже есть: это будущий 409, а не тихая перезапись
  assert.equal(saveEditorLayout(scope, 'shared', '{"v":2,"screens":{"a":{}}}', 0), 'conflict');
  assert.equal(saveEditorLayout(scope, 'shared', '{"v":2,"screens":{"a":{}}}', 1), 'saved');
  assert.equal(getEditorLayout(scope)?.rev, 2);
  assert.equal(saveEditorLayout(scope, 'shared', '{"v":2,"screens":{}}', 1), 'conflict');
  // строку удалили между прочтением и записью клиентом — 'missing' (роут отвечает как «вида нет»)
  const db = new Database(path.join(process.env.VIBE_DB_PATH as string, 'applications.db'));
  try {
    db.prepare('DELETE FROM editor_layout WHERE scope = ?').run(scope);
  } finally {
    db.close();
  }
  assert.equal(saveEditorLayout(scope, 'shared', '{"v":2,"screens":{}}', 2), 'missing');
  assert.equal(getEditorLayout(scope), null);
});

// ── миграция CHECK(scope) под 'screens' (ТЗ screen-view-persistence.md §6.2, SV-13, Р-8) ───────

/** Тот же DDL, что в `dbCore`: под старым списком scope получается дореформенная таблица. */
const layoutsDdl = (table: string, scopes: string) => `
  CREATE TABLE ${table} (
    promotion_id INTEGER NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
    scope TEXT NOT NULL CHECK (scope IN (${scopes})),
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    PRIMARY KEY (promotion_id, scope)
  )`;

const OLD_SCOPES = "'params','name','overview'";

const LIVE_DB = path.join(process.cwd(), 'data', 'applications.db');

const tmpDbFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-migration-')), 'applications.db');

const layoutRows = (instance: Database.Database) =>
  instance
    .prepare('SELECT promotion_id, scope, payload, updated_at FROM promotion_layouts ORDER BY promotion_id, scope')
    .all() as { promotion_id: number; scope: string; payload: string; updated_at: string }[];

const layoutDdl = (instance: Database.Database) =>
  (instance.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'promotion_layouts'").get() as { sql: string })
    .sql;

const countRows = (instance: Database.Database, table: string) =>
  (instance.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

/**
 * Откат копии в дореформенную форму: тест обязан проверять перенос и тогда, когда боевой файл уже
 * промигрирован (после первого запуска dev-сервера) — иначе миграция прошла бы молча.
 *
 * Строки `scope='screens'` снимаются: фаза C реально пишет их в рабочую БД, а в дореформенной
 * таблице их быть не может — старый CHECK такой insert отклоняет. Возвращает, сколько строк снято,
 * чтобы тест сказал об этом прямо вместо загадочного `CHECK constraint failed`.
 */
function forceOldScopeCheck(instance: Database.Database): number {
  const stale = instance.prepare(`SELECT count(*) AS n FROM promotion_layouts WHERE scope NOT IN (${OLD_SCOPES})`).get() as { n: number };
  instance.pragma('foreign_keys = OFF');
  try {
    instance.transaction(() => {
      instance.exec(`
        DELETE FROM promotion_layouts WHERE scope NOT IN (${OLD_SCOPES});
        ${layoutsDdl('promotion_layouts_old', OLD_SCOPES)};
        INSERT INTO promotion_layouts_old SELECT promotion_id, scope, payload, updated_at FROM promotion_layouts;
        DROP TABLE promotion_layouts;
        ALTER TABLE promotion_layouts_old RENAME TO promotion_layouts;
      `);
    })();
  } finally {
    instance.pragma('foreign_keys = ON');
  }
  return stale.n;
}

/** Снимок боевой БД без записи в оригинал: VACUUM INTO работает и на readonly-соединении. */
function snapshotLiveDb(destination: string): boolean {
  if (!fs.existsSync(LIVE_DB)) return false;
  const source = new Database(LIVE_DB, { readonly: true });
  try {
    source.prepare('VACUUM INTO ?').run(destination);
    return true;
  } finally {
    source.close();
  }
}

test('миграция CHECK(scope): строки целы, screens пишется, каскад живёт, повтор — no-op (SV-13)', () => {
  const file = tmpDbFile();
  const instance = new Database(file);
  instance.pragma('foreign_keys = ON');
  try {
    instance.exec('CREATE TABLE promotions (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL)');
    instance.exec(layoutsDdl('promotion_layouts', OLD_SCOPES));
    const promoStmt = instance.prepare('INSERT INTO promotions (id, name) VALUES (?, ?)');
    const rowStmt = instance.prepare('INSERT INTO promotion_layouts (promotion_id, scope, payload, updated_at) VALUES (?, ?, ?, ?)');
    for (const id of [4, 11, 12, 13]) {
      promoStmt.run(id, `Промо ${id}`);
      for (const scope of ['params', 'name', 'overview']) rowStmt.run(id, scope, `{"scope":"${scope}"}`, '2026-11-27T00:00:00Z');
    }
    // до миграции screens отклоняется тем самым CHECK'ом — иначе тест ничего не проверяет
    assert.throws(() => rowStmt.run(4, 'screens', '{}', '2026-11-27T00:00:00Z'), /CHECK constraint failed/);
    const before = layoutRows(instance);

    assert.equal(migratePromotionLayoutScopes(instance), true);
    assert.deepEqual(layoutRows(instance), before);
    assert.match(layoutDdl(instance), /'screens'/);

    // потолок снят: новая строка пишется штатным insert'ом
    rowStmt.run(4, 'screens', '{"v":2,"screens":{}}', '2026-11-27T00:00:01Z');
    const withScreens = layoutRows(instance);
    assert.equal(withScreens.length, before.length + 1);

    // FK после пересоздания таблицы: каскад удаления промоакции работает (FR-10 прежнего ТЗ)
    instance.prepare('DELETE FROM promotions WHERE id = ?').run(4);
    assert.equal(countRows(instance, 'promotion_layouts'), withScreens.length - 4);

    // идемпотентность: второй вызов ничего не меняет (§6.2 п.3)
    const after = layoutRows(instance);
    assert.equal(migratePromotionLayoutScopes(instance), false);
    assert.deepEqual(layoutRows(instance), after);
  } finally {
    instance.close();
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
});

test('миграция на копии боевой БД: промо 4/11/12/13 целы, screens пишется (SV-13, Р-8)', (t) => {
  const copy = tmpDbFile();
  if (!snapshotLiveDb(copy)) return t.skip('нет data/applications.db — копия боевой БД недоступна');
  const instance = new Database(copy);
  instance.pragma('foreign_keys = ON');
  try {
    const dropped = forceOldScopeCheck(instance);
    if (dropped > 0) t.diagnostic(`копия приведена к дореформенному CHECK: снято ${dropped} строк scope='screens'`);
    const promos = (instance.prepare('SELECT id FROM promotions ORDER BY id').all() as { id: number }[]).map((r) => r.id);
    const layoutsBefore = layoutRows(instance);
    const byKey = new Map(layoutsBefore.map((r) => [`${r.promotion_id}:${r.scope}`, r]));
    const editorBefore = countRows(instance, 'editor_layout');
    const mine = [4, 11, 12, 13].filter((id) => promos.includes(id));
    assert.ok(mine.length > 0, 'в боевой БД должны быть промоакции 4/11/12/13');

    assert.equal(migratePromotionLayoutScopes(instance), true);

    // ни одна строка вида не потерялась и не изменилась, остальные таблицы не затронуты
    const after = layoutRows(instance);
    assert.equal(after.length, layoutsBefore.length);
    for (const row of after) assert.deepEqual(row, byKey.get(`${row.promotion_id}:${row.scope}`));
    assert.equal(countRows(instance, 'promotions'), promos.length);
    assert.equal(countRows(instance, 'editor_layout'), editorBefore);

    // запись screens проходит и для боевой промоакции, и читается обратно
    instance
      .prepare("INSERT INTO promotion_layouts (promotion_id, scope, payload) VALUES (?, 'screens', ?)")
      .run(mine[0], '{"v":2,"screens":{}}');
    const written = instance
      .prepare("SELECT payload FROM promotion_layouts WHERE promotion_id = ? AND scope = 'screens'")
      .get(mine[0]) as { payload: string };
    assert.equal(written.payload, '{"v":2,"screens":{}}');
    // повторная миграция на промигрированной копии — no-op
    assert.equal(migratePromotionLayoutScopes(instance), false);
  } finally {
    instance.close();
    fs.rmSync(path.dirname(copy), { recursive: true, force: true });

function documentCount(id: number): number {
  const db = new Database(path.join(process.env.VIBE_DB_PATH as string, 'applications.db'), { readonly: true });
  try {
    const row = db.prepare('SELECT count(*) AS n FROM promotion_documents WHERE promotion_id = ?').get(id) as { n: number };
    return row.n;
  } finally {
    db.close();
  }
}

test('promotion_documents: createPromotion и getPromotion с document и без (TD-T09)', () => {
  const legacy = promo();
  const fetchedLegacy = getPromotion(legacy.id);
  assert.ok(fetchedLegacy);
  assert.equal(fetchedLegacy.document, null);
  assert.equal(documentCount(legacy.id), 0);

  const doc: PromotionDocumentPayload = {
    v: 1,
    screens: [
      { screenId: 'settings', title: 'Настройки', content: { limit: 10 } },
      { screenId: 'base', title: 'Базовый экран', content: null },
    ],
  };
  const created = createPromotion({
    type: 'test',
    name: 'С документом',
    description: 'TD-T09',
    channel: 'app',
    settings: '{"limit":10}',
    class: 'promo',
    document: doc,
  });
  const fetched = getPromotion(created.id);
  assert.ok(fetched);
  assert.deepEqual(fetched.document, doc);
  assert.equal(documentCount(created.id), 1);
});

test('promotion_documents: частичный updatePromotion не затирает document, а update с document обновляет (TD-T09)', () => {
  const doc1: PromotionDocumentPayload = {
    v: 1,
    screens: [{ screenId: 's1', title: 'Экран 1', content: { a: 1 } }],
  };
  const { id } = createPromotion({
    type: 'test',
    name: 'Частичный PATCH',
    description: 'TD-T09',
    channel: 'app',
    settings: '{"a":1}',
    class: 'promo',
    document: doc1,
  });

  // Частичный PATCH без document (как переключение active из PromotionsTable)
  const toggled = updatePromotion(id, { active: false });
  assert.ok(toggled);
  assert.equal(toggled.active, false);
  assert.deepEqual(toggled.document, doc1);

  // Обновление только document
  const doc2: PromotionDocumentPayload = {
    v: 1,
    screens: [
      { screenId: 's1', title: 'Экран 1', content: { a: 2 } },
      { screenId: 's2', title: 'Экран 2', content: null },
    ],
  };
  const updated = updatePromotion(id, { settings: '{"a":2}', document: doc2 });
  assert.ok(updated);
  assert.deepEqual(updated.document, doc2);
  assert.equal(documentCount(id), 1);

  // Каскадное удаление
  assert.ok(deletePromotion(id));
  assert.equal(documentCount(id), 0);
  assert.equal(getPromotion(id), null);
});

  }
});
