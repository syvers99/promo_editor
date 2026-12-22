import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createApplication, createPromotion, listPromotions } from '../../dbCore.ts';
import { promotionCreateSchema } from '../../promotionSchema.ts';
import { layoutPayloadSchemaFor, payloadMaxBytesForScope } from '../layoutSchema.ts';
import { seedDatabase } from '../../../../scripts/seed-db.mjs';

/**
 * Тесты накатки шаблонов (`npm run db:seed`) против той же SQLite, что и у приложения.
 * Каталог временный (как в `db.test.ts`), рабочий `data/applications.db` не трогается.
 */
const APP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-seed-test-'));
process.env.VIBE_DB_PATH = APP_DIR;
const APP_DB = path.join(APP_DIR, 'applications.db');
const FIXTURES = path.join(process.cwd(), 'db', 'seeds');

/**
 * База «А» создаётся боевым слоем: первый вызов к `dbCore` поднимает схему `getDb()`. Дальнейшие
 * прогоны сида идут поверх неё — ровно тот порядок, что на сервере (сначала приложение, потом seed).
 */
listPromotions();

type Row = Record<string, unknown>;

function query(dbPath: string, sql: string): Row[] {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db.prepare(sql).all() as Row[];
  } finally {
    db.close();
  }
}

function count(dbPath: string, table: string): number {
  return (query(dbPath, `SELECT count(*) AS n FROM ${table}`)[0] as { n: number }).n;
}

/** Снимок трёх таблиц целиком — для проверки идемпотентности. */
function snapshot(dbPath: string) {
  return {
    promotions: query(dbPath, 'SELECT * FROM promotions ORDER BY id'),
    promotion_layouts: query(dbPath, 'SELECT * FROM promotion_layouts ORDER BY promotion_id, scope'),
    editor_layout: query(dbPath, 'SELECT * FROM editor_layout ORDER BY scope'),
  };
}

function fixtureRows(table: 'promotions' | 'promotion_layouts' | 'editor_layout'): Row[] {
  const file = path.join(FIXTURES, `${table}.json`);
  return (JSON.parse(fs.readFileSync(file, 'utf8')) as { rows: Row[] }).rows;
}

test('seed накатывает фикстуры поверх схемы, созданной приложением', () => {
  const report = seedDatabase({ dbPath: APP_DB });
  assert.equal(report.tables.promotions.inserted, fixtureRows('promotions').length);
  assert.equal(report.tables.promotion_layouts.inserted, fixtureRows('promotion_layouts').length);
  assert.equal(report.tables.editor_layout.inserted, fixtureRows('editor_layout').length);
  assert.deepEqual(report.extras.promotions, []);

  const db = new Database(APP_DB);
  try {
    assert.deepEqual(db.pragma('foreign_key_check'), []);
  } finally {
    db.close();
  }
  // id сохраняются как есть, включая дыру id=2: на неё ссылаться не должны, но порядок важнее
  assert.deepEqual(
    query(APP_DB, 'SELECT id FROM promotions ORDER BY id').map((row) => row.id),
    fixtureRows('promotions').map((row) => row.id),
  );
});

test('повторный прогон идемпотентен: ни новых строк, ни сдвинувшихся дат и rev', () => {
  seedDatabase({ dbPath: APP_DB });
  const first = snapshot(APP_DB);
  const report = seedDatabase({ dbPath: APP_DB });

  assert.deepEqual(snapshot(APP_DB), first);
  assert.equal(report.tables.promotions.inserted, 0);
  assert.equal(report.tables.promotions.updated, fixtureRows('promotions').length);
  // rev глобального вида переносится из фикстуры: редактор, открывший экран с rev из базы,
  // не должен получить 409 на первом же сохранении
  assert.deepEqual(
    query(APP_DB, 'SELECT scope, rev FROM editor_layout ORDER BY scope'),
    fixtureRows('editor_layout').map((row) => ({ scope: row.scope, rev: row.rev })),
  );
});

test('--dry-run показывает эффект, но файл не меняет', () => {
  const before = snapshot(APP_DB);
  const report = seedDatabase({ dbPath: APP_DB, dryRun: true });
  assert.equal(report.tables.promotions.updated, fixtureRows('promotions').length);
  assert.deepEqual(snapshot(APP_DB), before);
});

test('битая фикстура откатывает прогон целиком, включая уже вставленные промоакции', () => {
  const broken = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-seed-broken-'));
  for (const table of ['promotions', 'promotion_layouts', 'editor_layout']) {
    fs.copyFileSync(path.join(FIXTURES, `${table}.json`), path.join(broken, `${table}.json`));
  }
  const layoutsFile = path.join(broken, 'promotion_layouts.json');
  const layouts = JSON.parse(fs.readFileSync(layoutsFile, 'utf8')) as { rows: Row[] };
  layouts.rows.push({ promotion_id: 999999, scope: 'params', payload: { v: 1 }, updated_at: null });
  fs.writeFileSync(layoutsFile, JSON.stringify(layouts));

  const before = snapshot(APP_DB);
  assert.throws(() => seedDatabase({ dbPath: APP_DB, fixturesDir: broken }), /promotion_id=999999/);
  assert.deepEqual(snapshot(APP_DB), before);
});

test('накатка не трогает заявки', () => {
  const application = createApplication({
    full_name: 'Тест заявки',
    email: 'seed-test@example.com',
    telegram: '@seedtest',
    pitch_deck_url: 'https://example.com/deck.pdf',
    project_stage: 'mvp',
    consent: true,
  });
  const before = query(APP_DB, 'SELECT * FROM applications');

  seedDatabase({ dbPath: APP_DB });
  seedDatabase({ dbPath: APP_DB });

  assert.deepEqual(query(APP_DB, 'SELECT * FROM applications'), before);
  assert.equal(count(APP_DB, 'applications'), 1);
  assert.ok(application.id);
});

test('следующая созданная промоакция получает id после максимального из фикстуры', () => {
  const maxId = Math.max(...fixtureRows('promotions').map((row) => row.id as number));
  const { id } = createPromotion({
    type: 'test',
    name: 'Промоакция после сида',
    description: 'Проверка sqlite_sequence',
    channel: 'app',
    settings: '{}',
    class: 'promo',
  });
  // без подъёма sqlite_sequence AUTOINCREMENT выдал бы id из диапазона фикстур и упёрся бы в PK
  assert.ok(id > maxId, `id ${id} должен быть больше ${maxId}`);

  const db = new Database(APP_DB);
  try {
    db.prepare('DELETE FROM promotions WHERE id = ?').run(id);
  } finally {
    db.close();
  }
});

test('DDL сида не разъезжается с DDL приложения', () => {
  const seededDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-seed-ddl-'));
  const seededDb = path.join(seededDir, 'applications.db');
  seedDatabase({ dbPath: seededDb });

  const tables = ['applications', 'promotions', 'editor_layout', 'promotion_layouts', 'promotion_documents'];
  const ddlOf = (dbPath: string) =>
    query(dbPath, "SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .filter((row) => tables.includes(String(row.name)))
      // SQLite хранит текст CREATE как в исходнике, поэтому сравниваем нормализуя пробелы
      .map((row) => `${row.name}: ${String(row.sql).replace(/\s+/g, ' ').trim()}`);

  assert.deepEqual(ddlOf(seededDb), ddlOf(APP_DB));

  for (const table of tables) {
    assert.deepEqual(
      query(seededDb, `PRAGMA table_info(${table})`),
      query(APP_DB, `PRAGMA table_info(${table})`),
      `колонки таблицы ${table} разошлись`,
    );
  }
});

test('фикстуры проходят боевые схемы: промоакций, payload вида и его потолка', () => {
  for (const row of fixtureRows('promotions')) {
    const parsed = promotionCreateSchema.safeParse({ ...row, settings: JSON.stringify(row.settings) });
    assert.ok(parsed.success, `promotions id=${row.id}: ${JSON.stringify(parsed.error?.issues)}`);
  }

  for (const table of ['promotion_layouts', 'editor_layout'] as const) {
    for (const row of fixtureRows(table)) {
      const scope = String(row.scope);
      const payload = row.payload;
      const parsed = layoutPayloadSchemaFor(scope).safeParse(payload);
      assert.ok(parsed.success, `${table} ${scope}: ${JSON.stringify(parsed.error?.issues)}`);

      const bytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');
      assert.ok(bytes <= payloadMaxBytesForScope(scope), `${table} ${scope}: ${bytes} байт — больше потолка`);
    }
  }
});
