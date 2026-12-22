// Выгрузка заявок из SQLite в CSV.
// Запуск: npm run export:csv [-- --db <путь к .db>] [--out <путь к .csv>]
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const DELIMITER = ';';
const COLUMNS = ['id', 'created_at', 'status', 'full_name', 'email', 'telegram', 'pitch_deck_url', 'project_stage'];

function parseArgs(argv) {
  const args = { db: path.join(process.cwd(), 'data', 'applications.db'), out: path.join(process.cwd(), 'exports', 'applications.csv') };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--db' && argv[i + 1]) args.db = path.resolve(argv[++i]);
    else if (argv[i] === '--out' && argv[i + 1]) args.out = path.resolve(argv[++i]);
    else {
      console.error(`Неизвестный аргумент: ${argv[i]}\nИспользование: npm run export:csv -- [--db файл.db] [--out файл.csv]`);
      process.exit(2);
    }
  }
  return args;
}

function cell(value) {
  let s = value == null ? '' : String(value);
  // Защита от формул в Excel/Sheets
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const { db: dbPath, out } = parseArgs(process.argv.slice(2));

if (!fs.existsSync(dbPath)) {
  console.error(`База данных не найдена: ${dbPath}\nОна создаётся при первой отправленной заявке. CSV не создан.`);
  process.exit(1);
}

let rows = [];
const db = new Database(dbPath, { readonly: true, fileMustExist: true });
try {
  const table = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='applications'").get();
  if (table) {
    rows = db.prepare(`SELECT ${COLUMNS.join(', ')} FROM applications ORDER BY created_at ASC, rowid ASC`).all();
  }
} finally {
  db.close();
}

const lines = [COLUMNS.join(DELIMITER), ...rows.map((r) => COLUMNS.map((c) => cell(r[c])).join(DELIMITER))];
fs.mkdirSync(path.dirname(out), { recursive: true });
// BOM, чтобы Excel корректно открыл кириллицу
fs.writeFileSync(out, '\uFEFF' + lines.join('\r\n') + '\r\n', 'utf8');

console.log(rows.length === 0 ? `Заявок нет. Создан CSV только с заголовком: ${out}` : `Выгружено заявок: ${rows.length}. Файл: ${out}`);
