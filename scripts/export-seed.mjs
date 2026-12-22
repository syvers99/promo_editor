// Выгрузка шаблонов (промоакции и сохранённый вид) из SQLite в JSON-фикстуры db/seeds/.
// Запуск: npm run db:export [-- --db <путь к .db>] [--out <каталог>] [--tables promotions,editor_layout]
//
// Фикстуры — источник истины для `npm run db:seed` на сервере, поэтому вывод детерминирован:
// фиксированный порядок колонок и строк, отступ 2, LF, никаких таймстемпов. Повторный экспорт
// неизменённой базы обязан давать байт-в-байт тот же файл, иначе git-диффы шумят и перестают
// быть ревьюируемым описанием правки шаблона. Заявки (`applications`) не выгружаются никогда:
// это реальные данные посетителей, а не шаблон.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Каталог фикстур по умолчанию — `db/seeds` от корня репозитория, а не от cwd скрипта. */
const DEFAULT_OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'db', 'seeds');

/**
 * Спецификация выгрузки: файл ← таблица. `columns` — белый список и он же порядок ключей в JSON;
 * `jsonColumns` хранятся в БД JSON-строками, а в фикстуре — вложенным объектом (ради диффов);
 * `boolColumns` в БД — 0/1, в фикстуре — true/false, чтобы человек читал файл без декодирования.
 */
const TABLE_SPECS = [
  {
    file: 'promotions.json',
    table: 'promotions',
    columns: [
      'id', 'type', 'name', 'description', 'active', 'duration', 'start_datetime', 'end_datetime',
      'channel', 'settings', 'priority', 'campaign', 'class', 'technical_description',
      'join_start_datetime', 'join_end_datetime', 'extended_description', 'auto_consent',
      'update_datetime', 'version',
    ],
    jsonColumns: ['settings'],
    boolColumns: ['active', 'auto_consent'],
    orderBy: 'id',
  },
  {
    file: 'promotion_layouts.json',
    table: 'promotion_layouts',
    columns: ['promotion_id', 'scope', 'payload', 'updated_at'],
    jsonColumns: ['payload'],
    boolColumns: [],
    orderBy: 'promotion_id, scope',
  },
  {
    file: 'editor_layout.json',
    table: 'editor_layout',
    columns: ['scope', 'owner', 'payload', 'rev', 'updated_at'],
    jsonColumns: ['payload'],
    boolColumns: [],
    orderBy: 'scope',
  },
];

function parseArgs(argv) {
  const args = {
    db: path.join(process.env.VIBE_DB_PATH ?? path.join(process.cwd(), 'data'), 'applications.db'),
    out: DEFAULT_OUT,
    tables: TABLE_SPECS.map((spec) => spec.table),
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--db' && argv[i + 1]) args.db = path.resolve(argv[++i]);
    else if (argv[i] === '--out' && argv[i + 1]) args.out = path.resolve(argv[++i]);
    else if (argv[i] === '--tables' && argv[i + 1]) args.tables = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    else {
      console.error(
        `Неизвестный аргумент: ${argv[i]}\n` +
          'Использование: npm run db:export -- [--db файл.db] [--out каталог] [--tables promotions,promotion_layouts,editor_layout]',
      );
      process.exit(2);
    }
  }
  const known = new Set(TABLE_SPECS.map((spec) => spec.table));
  const unknown = args.tables.filter((t) => !known.has(t));
  if (unknown.length > 0) {
    console.error(`Неизвестные таблицы: ${unknown.join(', ')}. Доступны: ${[...known].join(', ')}`);
    process.exit(2);
  }
  return args;
}

function tableExists(db, table) {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table),
  );
}

/**
 * Одна таблица → массив строк. Все колонки выписываются явно (в т.ч. `null`), чтобы в фикстуре
 * не появилось «ключа нет» там, где в БД `NULL`: сид различает эти состояния, и молча
 * проигнорированное поле превратилось бы в `undefined`, который better-sqlite3 не биндит.
 */
function exportTable(db, spec) {
  const rows = db.prepare(`SELECT ${spec.columns.join(', ')} FROM ${spec.table} ORDER BY ${spec.orderBy}`).all();
  return rows.map((row) => {
    const out = {};
    for (const column of spec.columns) {
      let value = row[column];
      if (spec.jsonColumns.includes(column) && value != null) {
        try {
          value = JSON.parse(value);
        } catch {
          // Битый JSON в БД означает, что шаблон в фикстуру не поедет: молча выгрузить строку
          // как строку — способ потерять настройки вида, которые UI потом «съест» без ошибки.
          const key = row.id ?? row.promotion_id ?? row.scope;
          throw new Error(`${spec.table} id=${key}: колонка ${column} — не JSON`);
        }
      }
      if (spec.boolColumns.includes(column) && value != null) value = value === 1;
      out[column] = value === undefined ? null : value;
    }
    return out;
  });
}

const { db: dbPath, out, tables } = parseArgs(process.argv.slice(2));

if (!fs.existsSync(dbPath)) {
  console.error(`База данных не найдена: ${dbPath}\nФикстуры не созданы.`);
  process.exit(1);
}

const db = new Database(dbPath, { readonly: true, fileMustExist: true });
try {
  fs.mkdirSync(out, { recursive: true });
  for (const spec of TABLE_SPECS.filter((s) => tables.includes(s.table))) {
    if (!tableExists(db, spec.table)) {
      console.warn(`Таблица ${spec.table} отсутствует — выгружаем пустой набор.`);
    }
    const rows = tableExists(db, spec.table) ? exportTable(db, spec) : [];
    const target = path.join(out, spec.file);
    fs.writeFileSync(target, `${JSON.stringify({ table: spec.table, rows }, null, 2)}\n`, 'utf8');
    console.log(`${spec.table}: ${rows.length} строк → ${path.relative(process.cwd(), target)}`);
  }
} catch (error) {
  console.error(`Выгрузка не удалась: ${error.message}`);
  process.exit(1);
} finally {
  db.close();
}
