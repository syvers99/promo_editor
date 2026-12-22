// Накатка шаблонов из db/seeds/*.json в SQLite: промоакции, per-promo вид и глобальный вид редактора.
// Запуск на сервере после деплоя: npm run db:seed [-- --db файл.db] [--fixtures каталог] [--prune] [--dry-run]
//
// Семантика: «шаблоны перезаписываются всегда» (upsert), повторный прогон безопасен. Заявки
// (`applications`) не читаются и не пишутся ни в одном режиме — это данные посетителей.
// Лишние строки на сервере по умолчанию остаются: они печатаются в отчёте, удаляются только
// флагом --prune.
//
// Скрипт — чистый Node без импорта TypeScript: боевой `src/lib/dbCore.ts` тянется только через
// `--experimental-strip-types` (Node >= 22.6), а сервер по .nvmrc живёт на Node 20. Поэтому DDL
// здесь продублирован; расхождение копий ловит тест «DDL не разъезжается» в
// src/lib/promoEditor/__tests__/dbSeed.test.ts.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_FIXTURES = path.join(ROOT, 'db', 'seeds');
const DEFAULT_DB = path.join(process.env.VIBE_DB_PATH ?? path.join(ROOT, 'data'), 'applications.db');

/** Scope'ы `promotion_layouts` — тот же список, что `PROMOTION_LAYOUT_SCOPES` в `dbCore.ts`. */
const PROMOTION_LAYOUT_SCOPES = ['params', 'name', 'overview', 'screens'];
/** Scope'ы `editor_layout` — они хранятся с префиксом редактора. */
const EDITOR_LAYOUT_SCOPES = [
  'promo-editor:params',
  'promo-editor:name',
  'promo-editor:overview',
  'promo-editor:screens',
];

const PROMOTION_COLUMNS = [
  'id', 'type', 'name', 'description', 'active', 'duration', 'start_datetime', 'end_datetime',
  'channel', 'settings', 'priority', 'campaign', 'class', 'technical_description',
  'join_start_datetime', 'join_end_datetime', 'extended_description', 'auto_consent',
  'update_datetime', 'version',
];

/**
 * Спецификация фикстуры: `columns` — белый список колонок, `required` — то, что обязано быть
 * (NOT NULL в схеме), `selectKeys`/`keyOfRow` — ключ строки для отчёта, сверки лишних и --prune.
 * Ключ — строка через `|`, чтобы одна логика работала и для составного (promotion_id, scope).
 */
const FIXTURE_SPECS = [
  {
    file: 'promotions.json',
    table: 'promotions',
    columns: PROMOTION_COLUMNS,
    jsonColumns: ['settings'],
    required: ['id', 'type', 'name', 'description', 'channel', 'settings', 'class', 'active', 'auto_consent'],
    key: (row) => String(row.id),
    selectKeys: 'SELECT id FROM promotions',
    keyOfRow: (record) => String(record.id),
    delete: (db, key) => db.prepare('DELETE FROM promotions WHERE id = ?').run(Number(key)),
  },
  {
    file: 'promotion_layouts.json',
    table: 'promotion_layouts',
    columns: ['promotion_id', 'scope', 'payload', 'updated_at'],
    jsonColumns: ['payload'],
    required: ['promotion_id', 'scope', 'payload'],
    key: (row) => `${row.promotion_id}|${row.scope}`,
    selectKeys: 'SELECT promotion_id, scope FROM promotion_layouts',
    keyOfRow: (record) => `${record.promotion_id}|${record.scope}`,
    delete: (db, key) => {
      const [promotionId, scope] = key.split('|');
      return db.prepare('DELETE FROM promotion_layouts WHERE promotion_id = ? AND scope = ?').run(Number(promotionId), scope);
    },
  },
  {
    file: 'editor_layout.json',
    table: 'editor_layout',
    columns: ['scope', 'owner', 'payload', 'rev', 'updated_at'],
    jsonColumns: ['payload'],
    required: ['scope', 'owner', 'payload'],
    key: (row) => row.scope,
    selectKeys: 'SELECT scope FROM editor_layout',
    keyOfRow: (record) => record.scope,
    delete: (db, key) => db.prepare('DELETE FROM editor_layout WHERE scope = ?').run(key),
  },
];

/** Ошибки сида: текст идёт в консоль, код возврата 1. */
class SeedError extends Error {}

/** Маркер отката при --dry-run: транзакция better-sqlite3 сворачивается на исключении. */
class DryRunRollback extends Error {}

/**
 * DDL четырёх таблиц — дословная копия `exec`-блока `getDb()` (`src/lib/dbCore.ts`).
 * `applications` создаётся, хотя сид к нему не прикасается: иначе на пустом сервере БД
 * получилась бы неполной и схему достраивало бы приложение первым же запросом.
 */
function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS applications (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      telegram TEXT NOT NULL DEFAULT '',
      pitch_deck_url TEXT NOT NULL,
      project_stage TEXT NOT NULL CHECK (project_stage IN ('idea','mvp','pilots','revenue')),
      status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','in_progress','done','cancelled')),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE IF NOT EXISTS promotions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK (length(type) <= 50),
      name TEXT NOT NULL CHECK (length(name) <= 255),
      description TEXT NOT NULL CHECK (length(description) <= 255),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      duration INTEGER,
      start_datetime TEXT,
      end_datetime TEXT,
      channel TEXT NOT NULL CHECK (length(channel) <= 10),
      settings TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 0,
      campaign TEXT CHECK (campaign IS NULL OR length(campaign) <= 50),
      class TEXT NOT NULL,
      technical_description TEXT CHECK (technical_description IS NULL OR length(technical_description) <= 255),
      join_start_datetime TEXT,
      join_end_datetime TEXT,
      extended_description TEXT CHECK (extended_description IS NULL OR length(extended_description) <= 255),
      auto_consent INTEGER NOT NULL DEFAULT 0 CHECK (auto_consent IN (0, 1)),
      update_datetime TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
      version INTEGER NOT NULL DEFAULT 2
    );
    CREATE TABLE IF NOT EXISTS editor_layout (
      scope TEXT PRIMARY KEY,
      owner TEXT NOT NULL DEFAULT 'shared',
      payload TEXT NOT NULL,
      rev INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
    );

    CREATE TABLE IF NOT EXISTS promotion_layouts (
      promotion_id INTEGER NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
      scope TEXT NOT NULL CHECK (scope IN ('params','name','overview','screens')),
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
      PRIMARY KEY (promotion_id, scope)
    );
    CREATE TABLE IF NOT EXISTS promotion_documents (
      promotion_id INTEGER PRIMARY KEY REFERENCES promotions(id) ON DELETE CASCADE,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
    );
  `);
}

/**
 * Миграция `CHECK (scope …)` под `'screens'` живёт только в `dbCore.migratePromotionLayoutScopes`
 * (ей нужен `PRAGMA foreign_keys = OFF` до транзакции). Если на сервере база старше миграции,
 * вставка `scope = 'screens'` упала бы с невнятным `CHECK constraint failed` — объясняем заранее.
 */
function assertScopeCheck(db) {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'promotion_layouts'")
    .get();
  if (row?.sql && !row.sql.includes("'screens'")) {
    throw new SeedError(
      "Схема promotion_layouts без scope 'screens' — база создана до миграции. " +
        'Один раз запустите приложение (npm run start), затем повторите npm run db:seed.',
    );
  }
}

/**
 * Фикстура → массив строк со всей предварительной проверкой. Ошибки аккумулируются: человек
 * чинит JSON руками, и показать сразу все честнее, чем падать на первой.
 */
function readFixture(fixturesDir, spec, errors) {
  const file = path.join(fixturesDir, spec.file);
  if (!fs.existsSync(file)) {
    errors.push(`${spec.file}: файл не найден (${file})`);
    return [];
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    errors.push(`${spec.file}: не читается как JSON — ${error.message}`);
    return [];
  }
  if (parsed?.table !== spec.table) {
    errors.push(`${spec.file}: table='${parsed?.table ?? '—'}', ожидался '${spec.table}'`);
    return [];
  }
  if (!Array.isArray(parsed.rows)) {
    errors.push(`${spec.file}: rows — не массив`);
    return [];
  }

  const allowed = new Set(spec.columns);
  const seen = new Set();
  parsed.rows.forEach((row, index) => {
    const at = `${spec.file}[${index}] ${spec.key(row)}`;
    for (const column of Object.keys(row)) {
      if (!allowed.has(column)) errors.push(`${at}: неизвестная колонка '${column}'`);
    }
    for (const column of spec.required) {
      if (row[column] === undefined || row[column] === null) errors.push(`${at}: колонка '${column}' обязательна`);
    }
    for (const column of spec.jsonColumns) {
      // строка вместо объекта — частая ручная правка; сесть её как строку значит записать
      // двойное экранирование, а UI потом молча «съест» такие настройки
      if (row[column] !== undefined && row[column] !== null && typeof row[column] !== 'object') {
        errors.push(`${at}: колонка '${column}' должна быть JSON-объектом, а не строкой или числом`);
      }
    }
    const key = spec.key(row);
    if (seen.has(key)) errors.push(`${at}: дубль ключа строки`);
    seen.add(key);

    if (spec.table === 'promotion_layouts' && !PROMOTION_LAYOUT_SCOPES.includes(row.scope)) {
      errors.push(`${at}: scope '${row.scope}' недопустим, ожидается ${PROMOTION_LAYOUT_SCOPES.join(' | ')}`);
    }
    if (spec.table === 'editor_layout') {
      if (!EDITOR_LAYOUT_SCOPES.includes(row.scope)) {
        errors.push(`${at}: scope '${row.scope}' недопустим, ожидается ${EDITOR_LAYOUT_SCOPES.join(' | ')}`);
      }
      // PK editor_layout — только scope: строка с другим owner перезаписала бы чужие настройки
      if (row.owner !== 'shared') errors.push(`${at}: owner='${row.owner}' вместо 'shared'`);
    }
  });
  return parsed.rows;
}

/**
 * Даты и `rev` пишутся из фикстуры, а не `now()`: иначе два прогона не равны (идемпотентность
 * непроверяема), а `rev: 36` превратился бы в 1 и у открытого редактора каждый PUT давал бы 409.
 */
function promotionParams(row) {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    description: row.description,
    // better-sqlite3 не биндит boolean и undefined — приводим к 1/0 и null, как createPromotion
    active: row.active ? 1 : 0,
    duration: row.duration ?? null,
    start_datetime: row.start_datetime ?? null,
    end_datetime: row.end_datetime ?? null,
    channel: row.channel,
    settings: JSON.stringify(row.settings),
    priority: row.priority ?? 0,
    campaign: row.campaign ?? null,
    class: row.class,
    technical_description: row.technical_description ?? null,
    join_start_datetime: row.join_start_datetime ?? null,
    join_end_datetime: row.join_end_datetime ?? null,
    extended_description: row.extended_description ?? null,
    auto_consent: row.auto_consent ? 1 : 0,
    update_datetime: row.update_datetime ?? null,
    version: row.version ?? 2,
  };
}

/**
 * AUTOINCREMENT берёт следующий id из sqlite_sequence; без подъёма первый созданный на сервере
 * объект получил бы id из диапазона фикстур и упёрся бы в PRIMARY KEY. Понижать seq нельзя, а
 * ON CONFLICT(name) по sqlite_sequence не работает — UNIQUE-индекса у неё нет.
 */
function bumpPromotionSequence(db) {
  const max = db.prepare('SELECT COALESCE(max(id), 0) AS m FROM promotions').get().m;
  const row = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'promotions'").get();
  const from = row ? row.seq : null;
  if (!row) db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('promotions', ?)").run(max);
  else if (row.seq < max) db.prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = 'promotions'").run(max);
  return { from, to: db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'promotions'").get().seq };
}

/**
 * Накатка шаблонов. Возвращает счётчики по таблицам, состояние sqlite_sequence и список лишних
 * строк на сервере. При любой ошибке транзакция откатывается целиком — неполного состояния не бывает.
 */
export function seedDatabase({
  dbPath = DEFAULT_DB,
  fixturesDir = DEFAULT_FIXTURES,
  prune = false,
  dryRun = false,
} = {}) {
  const errors = [];
  const fixtures = new Map();
  for (const spec of FIXTURE_SPECS) fixtures.set(spec.table, readFixture(fixturesDir, spec, errors));

  const promoIds = new Set(fixtures.get('promotions').map((row) => row.id));
  for (const row of fixtures.get('promotion_layouts')) {
    if (!promoIds.has(row.promotion_id)) {
      errors.push(`promotion_layouts.json: promotion_id=${row.promotion_id} нет среди промоакций фикстуры`);
    }
  }
  if (errors.length > 0) throw new SeedError(`Фикстуры невалидны:\n  - ${errors.join('\n  - ')}`);

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const fresh = !fs.existsSync(dbPath);
  const db = new Database(dbPath);
  try {
    if (fresh) db.pragma('journal_mode = WAL');
    // per-connection и по умолчанию OFF: без него битые ссылки не упали бы, а --prune оставил
    // сирот в promotion_layouts (тот же приём, что в getDb())
    db.pragma('foreign_keys = ON');
    ensureSchema(db);
    assertScopeCheck(db);

    const report = { tables: {}, sequence: {}, extras: {} };

    const inTransaction = db.transaction(() => {
      for (const spec of FIXTURE_SPECS) {
        const rows = fixtures.get(spec.table);
        // снимок ключей «до» нужен, чтобы отличить новую строку от перезаписанной: upsert сам
        // по себе этого не различает
        const before = new Set(db.prepare(spec.selectKeys).all().map((record) => spec.keyOfRow(record)));
        let inserted = 0;
        let updated = 0;

        if (spec.table === 'promotions') {
          // ON CONFLICT DO UPDATE, а не INSERT OR REPLACE: REPLACE = DELETE+INSERT, а у
          // promotion_layouts включён ON DELETE CASCADE — «перезапись» снесла бы вид промоакции
          const stmt = db.prepare(`
            INSERT INTO promotions (${PROMOTION_COLUMNS.join(', ')})
            VALUES (@${PROMOTION_COLUMNS.join(', @')})
            ON CONFLICT(id) DO UPDATE SET
              type = excluded.type, name = excluded.name, description = excluded.description,
              active = excluded.active, duration = excluded.duration,
              start_datetime = excluded.start_datetime, end_datetime = excluded.end_datetime,
              channel = excluded.channel, settings = excluded.settings, priority = excluded.priority,
              campaign = excluded.campaign, class = excluded.class,
              technical_description = excluded.technical_description,
              join_start_datetime = excluded.join_start_datetime, join_end_datetime = excluded.join_end_datetime,
              extended_description = excluded.extended_description, auto_consent = excluded.auto_consent,
              update_datetime = excluded.update_datetime, version = excluded.version
          `);
          for (const row of rows) {
            stmt.run(promotionParams(row));
            if (before.has(spec.key(row))) updated++; else inserted++;
          }
        } else if (spec.table === 'promotion_layouts') {
          // тот же upsert, что upsertPromotionLayouts в dbCore
          const stmt = db.prepare(`
            INSERT INTO promotion_layouts (promotion_id, scope, payload, updated_at)
            VALUES (@promotion_id, @scope, @payload, @updated_at)
            ON CONFLICT(promotion_id, scope) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
          `);
          for (const row of rows) {
            stmt.run({
              promotion_id: row.promotion_id,
              scope: row.scope,
              payload: JSON.stringify(row.payload),
              updated_at: row.updated_at ?? null,
            });
            if (before.has(spec.key(row))) updated++; else inserted++;
          }
        } else {
          // rev перезаписывается фикстурой осознанно (шаблон всегда побеждает): клиент с более
          // высоким rev штатно получит 409 и «Взять актуальный»
          const stmt = db.prepare(`
            INSERT INTO editor_layout (scope, owner, payload, rev, updated_at)
            VALUES (@scope, @owner, @payload, @rev, @updated_at)
            ON CONFLICT(scope) DO UPDATE SET owner = excluded.owner, payload = excluded.payload,
              rev = excluded.rev, updated_at = excluded.updated_at
          `);
          for (const row of rows) {
            stmt.run({
              scope: row.scope,
              owner: row.owner,
              payload: JSON.stringify(row.payload),
              rev: row.rev ?? 1,
              updated_at: row.updated_at ?? null,
            });
            if (before.has(spec.key(row))) updated++; else inserted++;
          }
        }

        report.tables[spec.table] = { inserted, updated, total: rows.length, deleted: 0 };
        const wanted = new Set(rows.map((row) => spec.key(row)));
        report.extras[spec.table] = db
          .prepare(spec.selectKeys)
          .all()
          .map((record) => spec.keyOfRow(record))
          .filter((key) => !wanted.has(key));
      }

      // ссылки проверяем до commit: проверка после коммита оставила бы в бою битый шаблон
      const violations = db.pragma('foreign_key_check');
      if (violations.length > 0) throw new SeedError(`Нарушены внешние ключи: ${JSON.stringify(violations)}`);

      // prune — после upsert'а и проверки ссылок: удаление родителя каскадом уносит его вид,
      // поэтому порядок фикстур (promotions первым) важен и здесь
      if (prune) {
        for (const spec of FIXTURE_SPECS) {
          const stats = report.tables[spec.table];
          // пустая фикстура prune не включает: «не экспортировал» не значит «удали на сервере всё»
          if (stats.total === 0) continue;
          for (const key of report.extras[spec.table]) stats.deleted += spec.delete(db, key).changes;
          // после prune «лишнего» не остаётся: иначе отчёт показал бы удалённые строки как живые
          report.extras[spec.table] = [];
        }
      }

      report.sequence = bumpPromotionSequence(db);
      if (dryRun) throw new DryRunRollback();
    });

    try {
      inTransaction();
    } catch (error) {
      // --dry-run идёт тем же кодом и откатывается намеренно: отчёт показывается настоящий,
      // а файл БД остаётся нетронутым. Любая другая ошибка — наружу, транзакция уже свёрнута.
      if (!(error instanceof DryRunRollback)) throw error;
    }

    return report;
  } finally {
    db.close();
  }
}

function parseArgs(argv) {
  const args = { db: DEFAULT_DB, fixtures: DEFAULT_FIXTURES, prune: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--db' && argv[i + 1]) args.db = path.resolve(argv[++i]);
    else if (argv[i] === '--fixtures' && argv[i + 1]) args.fixtures = path.resolve(argv[++i]);
    else if (argv[i] === '--prune') args.prune = true;
    else if (argv[i] === '--dry-run') args.dryRun = true;
    else {
      console.error(
        `Неизвестный аргумент: ${argv[i]}\n` +
          'Использование: npm run db:seed -- [--db файл.db] [--fixtures каталог] [--prune] [--dry-run]',
      );
      process.exit(2);
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  try {
    const report = seedDatabase({ dbPath: args.db, fixturesDir: args.fixtures, prune: args.prune, dryRun: args.dryRun });
    if (args.dryRun) console.log('--dry-run: изменения не записаны, показан эффект прогона.');
    for (const spec of FIXTURE_SPECS) {
      const item = report.tables[spec.table];
      const deleted = args.prune ? `, удалено ${item.deleted}` : '';
      console.log(`${spec.table}: ${item.total} строк (новых ${item.inserted}, обновлено ${item.updated}${deleted})`);
      if (report.extras[spec.table].length > 0) {
        console.log(`  лишнее на сервере, в фикстурах нет: ${report.extras[spec.table].join(', ')}`);
      }
    }
    console.log(`sqlite_sequence promotions: ${report.sequence.from} → ${report.sequence.to}`);
  } catch (error) {
    console.error(`Накатка не удалась: ${error.message}`);
    process.exit(1);
  }
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
