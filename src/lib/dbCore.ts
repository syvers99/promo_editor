import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ApplicationInput } from './applicationSchema';
import type { PromotionCreateInput, PromotionUpdateInput } from './promotionSchema';
import type { Promotion, PromotionDocumentPayload } from '@/types';

/**
 * Слой SQLite без `server-only`: `node:test` не умеет Condition evaluation
 * (`server-only` бросает на import в чистом Node), а тесты БД (promotion_layouts,
 * каскад AC-6) должны гоняться через `npm test`. Продакшн импортирует `@/lib/db` —
 * фасад с `server-only`; этот модуль — его реализация.
 */

let db: Database.Database | null = null;

/**
 * Scope'ы, которые допускает `CHECK` таблицы per-promo вида. `'screens'` добавлен ТЗ
 * screen-view-persistence.md §6.2 (Д-2); список участвует и в первичном CREATE, и в миграции,
 * чтобы DDL не разъезжался с признаком выполненной миграции.
 */
const PROMOTION_LAYOUT_SCOPES = "'params','name','overview','screens'";

/**
 * DDL `promotion_layouts`: одна строка для первого создания и для пересоздания при миграции.
 * Для временной таблицы `IF NOT EXISTS` не ставим — осколок прошлой миграции должен упасть
 * громко, а не подмешать строки в чужую таблицу.
 */
const promotionLayoutsDdl = (table: string, scopes: string, ifNotExists = false) => `
    CREATE TABLE ${ifNotExists ? 'IF NOT EXISTS ' : ''}${table} (
      promotion_id INTEGER NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
      scope TEXT NOT NULL CHECK (scope IN (${scopes})),
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
      PRIMARY KEY (promotion_id, scope)
    )`;

/**
 * Миграция `CHECK (scope …)` под `'screens'` (ТЗ §6.2, риск Р-8). SQLite не изменяет constraint,
 * поэтому таблица пересоздаётся в транзакции: новая таблица → перенос строк → DROP → RENAME.
 * Признак выполненной миграции — текст `sql` в `sqlite_master` содержит `'screens'`, поэтому
 * повторный запуск не делает ничего (идемпотентность, требование §6.2 п.3).
 *
 * `PRAGMA foreign_keys = OFF` обязателен ДО транзакции (внутри транзакции pragma — no-op):
 * без него DROP+RENAME задевал бы проверку ссылок. Откат — только возврат файла БД из копии.
 * Возвращает `true`, если схема пересоздана (тест SV-13 проверяет повторный вызов как no-op).
 */
export function migratePromotionLayoutScopes(instance: Database.Database): boolean {
  const row = instance
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'promotion_layouts'")
    .get() as { sql?: string } | undefined;
  if (!row?.sql || row.sql.includes("'screens'")) return false;
  instance.pragma('foreign_keys = OFF');
  try {
    instance.transaction(() => {
      instance.exec(`
        ${promotionLayoutsDdl('promotion_layouts_new', PROMOTION_LAYOUT_SCOPES)};
        INSERT INTO promotion_layouts_new (promotion_id, scope, payload, updated_at)
          SELECT promotion_id, scope, payload, updated_at FROM promotion_layouts;
        DROP TABLE promotion_layouts;
        ALTER TABLE promotion_layouts_new RENAME TO promotion_layouts;
      `);
    })();
  } finally {
    instance.pragma('foreign_keys = ON');
  }
  return true;
}

function getDb(): Database.Database {
  if (db) return db;
  // VIBE_DB_PATH — каталог файла БД только для тестов/отладки (node-test пишет во временную
  // директорию, а не в рабочий data/); product-фичей не является
  const dir = process.env.VIBE_DB_PATH ?? path.join(process.cwd(), 'data');
  fs.mkdirSync(dir, { recursive: true });
  const instance = new Database(path.join(dir, 'applications.db'));
  instance.pragma('journal_mode = WAL');
  // REFERENCES игнорируется без этого PRAGMA — каскад удаления layout'ов (FR-10) не работал бы
  instance.pragma('foreign_keys = ON');
  instance.exec(`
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
    ${promotionLayoutsDdl('promotion_layouts', PROMOTION_LAYOUT_SCOPES, true)};
    CREATE TABLE IF NOT EXISTS promotion_documents (
      promotion_id INTEGER PRIMARY KEY REFERENCES promotions(id) ON DELETE CASCADE,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
    );
  `);
  migratePromotionLayoutScopes(instance);
  db = instance;
  return instance;
}

export function createApplication(input: ApplicationInput): { id: string } {
  const id = randomUUID();
  getDb()
    .prepare(
      `INSERT INTO applications (id, full_name, email, telegram, pitch_deck_url, project_stage, status)
       VALUES (@id, @full_name, @email, @telegram, @pitch_deck_url, @project_stage, 'created')`,
    )
    .run({
      id,
      full_name: input.full_name,
      email: input.email,
      telegram: input.telegram,
      pitch_deck_url: input.pitch_deck_url,
      project_stage: input.project_stage,
    });
  return { id };
}

type PromotionRow = Omit<Promotion, 'active' | 'auto_consent'> & {
  active: number;
  auto_consent: number;
};

function toPromotion(row: PromotionRow): Promotion {
  return { ...row, active: row.active === 1, auto_consent: row.auto_consent === 1 };
}

export function listPromotions(filter: { active?: boolean } = {}): Promotion[] {
  const where = filter.active === undefined ? '' : 'WHERE active = @active';
  const rows = getDb()
    .prepare(`SELECT * FROM promotions ${where} ORDER BY priority DESC, id`)
    .all(filter.active === undefined ? {} : { active: filter.active ? 1 : 0 }) as PromotionRow[];
  return rows.map(toPromotion);
}

function parsePromotionDocument(payload: string | undefined, promotionId: number): PromotionDocumentPayload | null {
  if (!payload) return null;
  try {
    const parsed = JSON.parse(payload) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      (parsed as { v?: unknown }).v === 1 &&
      Array.isArray((parsed as { screens?: unknown }).screens)
    ) {
      return parsed as PromotionDocumentPayload;
    }
    console.error(`Некорректный формат promotion_documents для промоакции ${promotionId}`);
    return null;
  } catch (error) {
    console.error(`Ошибка парсинга promotion_documents для промоакции ${promotionId}:`, error);
    return null;
  }
}

export function getPromotion(id: number): Promotion | null {
  const instance = getDb();
  const row = instance.prepare('SELECT * FROM promotions WHERE id = ?').get(id) as PromotionRow | undefined;
  if (!row) return null;
  const docRow = instance
    .prepare('SELECT payload FROM promotion_documents WHERE promotion_id = ?')
    .get(id) as { payload: string } | undefined;
  return {
    ...toPromotion(row),
    document: parsePromotionDocument(docRow?.payload, id),
  };
}

export function createPromotion(
  input: PromotionCreateInput & { document?: PromotionDocumentPayload | null },
): { id: number } {
  const instance = getDb();
  const write = instance.transaction(() => {
    const info = instance
      .prepare(
        `INSERT INTO promotions (type, name, description, channel, settings, class,
                                 active, duration, start_datetime, end_datetime, priority,
                                 campaign, technical_description, join_start_datetime, join_end_datetime,
                                 extended_description, auto_consent, version)
         VALUES (@type, @name, @description, @channel, @settings, @class,
                 @active, @duration, @start_datetime, @end_datetime, @priority,
                 @campaign, @technical_description, @join_start_datetime, @join_end_datetime,
                 @extended_description, @auto_consent, @version)`,
      )
      .run({
        type: input.type,
        name: input.name,
        description: input.description,
        channel: input.channel,
        settings: input.settings,
        class: input.class,
        active: (input.active ?? true) ? 1 : 0,
        duration: input.duration ?? null,
        start_datetime: input.start_datetime ?? null,
        end_datetime: input.end_datetime ?? null,
        priority: input.priority ?? 0,
        campaign: input.campaign ?? null,
        technical_description: input.technical_description ?? null,
        join_start_datetime: input.join_start_datetime ?? null,
        join_end_datetime: input.join_end_datetime ?? null,
        extended_description: input.extended_description ?? null,
        auto_consent: input.auto_consent ? 1 : 0,
        version: input.version ?? 2,
      });
    const id = Number(info.lastInsertRowid);
    if (input.document !== undefined && input.document !== null) {
      instance
        .prepare(
          `INSERT INTO promotion_documents (promotion_id, payload)
           VALUES (@id, @payload)`,
        )
        .run({ id, payload: JSON.stringify(input.document) });
    }
    return { id };
  });
  return write();
}

const UPDATABLE_PROMOTION_FIELDS = [
  'type', 'name', 'description', 'channel', 'settings', 'class', 'active', 'duration',
  'start_datetime', 'end_datetime', 'priority', 'campaign', 'technical_description',
  'join_start_datetime', 'join_end_datetime', 'extended_description', 'auto_consent', 'version',
] as const satisfies readonly (keyof PromotionUpdateInput)[];

export function updatePromotion(
  id: number,
  patch: PromotionUpdateInput & { document?: PromotionDocumentPayload | null },
): Promotion | null {
  const sets: string[] = [];
  const params: Record<string, unknown> = { id };
  for (const field of UPDATABLE_PROMOTION_FIELDS) {
    if (!(field in patch)) continue;
    const value = patch[field];
    if (field === 'active' || field === 'auto_consent') {
      params[field] = value ? 1 : 0;
    } else {
      params[field] = value ?? null;
    }
    sets.push(`${field} = @${field}`);
  }
  const hasDocumentPatch = 'document' in patch && patch.document !== undefined;
  if (sets.length === 0 && !hasDocumentPatch) return getPromotion(id);
  // update_datetime проставляем вручную: DEFAULT срабатывает только при INSERT.
  sets.push("update_datetime = strftime('%Y-%m-%dT%H:%M:%SZ','now')");

  const instance = getDb();
  const write = instance.transaction(() => {
    const info = instance
      .prepare(`UPDATE promotions SET ${sets.join(', ')} WHERE id = @id`)
      .run(params);
    if (info.changes === 0) return false;
    if (hasDocumentPatch) {
      if (patch.document === null) {
        instance.prepare('DELETE FROM promotion_documents WHERE promotion_id = ?').run(id);
      } else {
        instance
          .prepare(
            `INSERT INTO promotion_documents (promotion_id, payload, updated_at)
             VALUES (@id, @payload, strftime('%Y-%m-%dT%H:%M:%SZ','now'))
             ON CONFLICT(promotion_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
          )
          .run({ id, payload: JSON.stringify(patch.document) });
      }
    }
    return true;
  });
  if (!write()) return null;
  return getPromotion(id);
}

export function deletePromotion(id: number): boolean {
  return getDb().prepare('DELETE FROM promotions WHERE id = ?').run(id).changes > 0;
}

/** Строка сохранённого вида экрана: payload — JSON-строка, семантику знает только клиент. */
export type EditorLayoutRow = { payload: string; rev: number; updatedAt: string };

export function getEditorLayout(scope: string, owner = 'shared'): EditorLayoutRow | null {
  const row = getDb()
    .prepare('SELECT payload, rev, updated_at FROM editor_layout WHERE scope = @scope AND owner = @owner')
    .get({ scope, owner }) as { payload: string; rev: number; updated_at: string } | undefined;
  return row ? { payload: row.payload, rev: row.rev, updatedAt: row.updated_at } : null;
}

/** Несколько глобальных видов одним запросом (SSR-сид страницы): меньше round-trip'ов на рендер. */
export function getEditorLayouts(scopes: readonly string[], owner = 'shared'): Record<string, EditorLayoutRow> {
  if (scopes.length === 0) return {};
  const params: Record<string, string> = { owner };
  const marks = scopes.map((scope, i) => {
    params[`s${i}`] = scope;
    return `@s${i}`;
  });
  const rows = getDb()
    .prepare(`SELECT scope, payload, rev, updated_at FROM editor_layout WHERE owner = @owner AND scope IN (${marks.join(',')})`)
    .all(params) as { scope: string; payload: string; rev: number; updated_at: string }[];
  const out: Record<string, EditorLayoutRow> = {};
  for (const r of rows) out[r.scope] = { payload: r.payload, rev: r.rev, updatedAt: r.updated_at };
  return out;
}

/**
 * Оптимистичная запись вида: `baseRev` — rev, который видел клиент (0 — «строки нет»).
 * Один подготовленный запрос без read-modify-write; при несовпадении `rev` — 'conflict',
 * если строку успели удалить — 'missing'. `updated_at` проставляем вручную, как `update_datetime` в `updatePromotion`.
 */
export function saveEditorLayout(scope: string, owner: string, payload: string, baseRev: number): 'saved' | 'conflict' | 'missing' {
  const instance = getDb();
  const now = "strftime('%Y-%m-%dT%H:%M:%SZ','now')";
  if (baseRev === 0) {
    const info = instance
      .prepare(`INSERT INTO editor_layout (scope, owner, payload, rev, updated_at) VALUES (@scope, @owner, @payload, 1, ${now}) ON CONFLICT DO NOTHING`)
      .run({ scope, owner, payload });
    return info.changes === 1 ? 'saved' : 'conflict';
  }
  const info = instance
    .prepare(`UPDATE editor_layout SET payload = @payload, rev = rev + 1, updated_at = ${now} WHERE scope = @scope AND owner = @owner AND rev = @baseRev`)
    .run({ scope, owner, payload, baseRev });
  if (info.changes === 1) return 'saved';
  const exists = instance.prepare('SELECT 1 FROM editor_layout WHERE scope = @scope AND owner = @owner').get({ scope, owner });
  return exists ? 'conflict' : 'missing';
}

// ── per-promo вид: `promotion_layouts` (ТЗ layout-per-promo.md §7) ──────────────────────────

/** Строка per-promo вида: scope — 'params' | 'name' | 'overview', payload — JSON-строка своей схемы. */
export type PromotionLayoutRow = { scope: string; payload: string; updatedAt: string };

/** Промоакции нет — API превращает в 404 (upsert обязан проверять существование, ТЗ §8.2). */
export class PromotionNotFoundError extends Error {
  constructor(id: number) {
    super(`Промоакция ${id} не найдена`);
    this.name = 'PromotionNotFoundError';
  }
}

/**
 * Собственные настройки вида промоакции. `null` — самой промоакции нет (роут отличает 404
 * от штатного пустого набора); `[]` — промо есть, своих настроек нет (fallback — клиент, Д-4).
 */
export function getPromotionLayouts(id: number): PromotionLayoutRow[] | null {
  const instance = getDb();
  if (!instance.prepare('SELECT 1 FROM promotions WHERE id = ?').get(id)) return null;
  const rows = instance
    .prepare('SELECT scope, payload, updated_at FROM promotion_layouts WHERE promotion_id = ? ORDER BY scope')
    .all(id) as { scope: string; payload: string; updated_at: string }[];
  return rows.map((r) => ({ scope: r.scope, payload: r.payload, updatedAt: r.updated_at }));
}

/**
 * Last-write-wins без `rev` (Д-6): один prepared upsert на строку в транзакции;
 * `updated_at` — вручную (DEFAULT работает только при INSERT, паттерн `updatePromotion`).
 */
export function upsertPromotionLayouts(id: number, rows: { scope: string; payload: string }[]): void {
  const instance = getDb();
  const write = instance.transaction((items: { scope: string; payload: string }[]) => {
    if (!instance.prepare('SELECT 1 FROM promotions WHERE id = ?').get(id)) throw new PromotionNotFoundError(id);
    const stmt = instance.prepare(
      `INSERT INTO promotion_layouts (promotion_id, scope, payload, updated_at)
       VALUES (@id, @scope, @payload, strftime('%Y-%m-%dT%H:%M:%SZ','now'))
       ON CONFLICT(promotion_id, scope) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    );
    for (const item of items) stmt.run({ id, scope: item.scope, payload: item.payload });
  });
  write(rows);
}
