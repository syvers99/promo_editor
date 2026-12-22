/**
 * Декларация для `seed-db.mjs`: скрипт пишется на чистом Node (без импорта TypeScript), чтобы
 * работать на серверном Node 20, а тест под `--experimental-strip-types` импортирует его
 * напрямую — типы этого импорта описаны здесь.
 */
export interface SeedTableReport {
  inserted: number;
  updated: number;
  total: number;
  deleted: number;
}

export interface SeedReport {
  tables: Record<'promotions' | 'promotion_layouts' | 'editor_layout', SeedTableReport>;
  sequence: { from: number | null; to: number };
  extras: Record<'promotions' | 'promotion_layouts' | 'editor_layout', string[]>;
}

export function seedDatabase(options?: {
  dbPath?: string;
  fixturesDir?: string;
  prune?: boolean;
  dryRun?: boolean;
}): SeedReport;
