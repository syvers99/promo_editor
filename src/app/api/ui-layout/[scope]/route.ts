import { NextResponse } from 'next/server';
import { getEditorLayout, saveEditorLayout } from '@/lib/db';
import {
  LAYOUT_SCOPES,
  parseLayoutPut,
  payloadMaxBytesForScope,
  toLayoutFieldErrors,
} from '@/lib/promoEditor/layoutSchema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ scope: string }> };

/** MVP без авторизации: все пользователи редактора делят один вид; `owner` — место под пер-профиль. */
const OWNER = 'shared';

/** scope сверяется по белому списку — иначе API позволил бы писать произвольные ключи. */
async function resolveScope(context: Context): Promise<string | null> {
  const { scope } = await context.params;
  let raw = scope;
  try {
    raw = decodeURIComponent(scope);
  } catch {
    /* не-URI-строка — сверим как есть, белый список её не пропустит */
  }
  return LAYOUT_SCOPES.includes(raw) ? raw : null;
}

function unknownScope() {
  return NextResponse.json({ error: 'Неизвестный экран' }, { status: 400 });
}

export async function GET(_request: Request, context: Context) {
  const scope = await resolveScope(context);
  if (scope === null) return unknownScope();

  try {
    const row = getEditorLayout(scope, OWNER);
    // 404 — штатный «вида ещё нет»: клиент покажет дефолт схемы и не покажет ошибку
    if (!row) return NextResponse.json({ error: 'Вид не сохранён' }, { status: 404 });
    return NextResponse.json({ scope, payload: JSON.parse(row.payload), rev: row.rev, updatedAt: row.updatedAt });
  } catch (e) {
    console.error('Не удалось получить вид экрана', e);
    return NextResponse.json({ error: 'Не удалось получить вид экрана' }, { status: 500 });
  }
}

export async function PUT(request: Request, context: Context) {
  const scope = await resolveScope(context);
  if (scope === null) return unknownScope();

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return NextResponse.json({ error: 'Некорректный JSON' }, { status: 400 });
  }
  // потолок зависит от scope (вид экранов документа крупнее макета «Параметров», Д-6) — до parse тела
  const maxBytes = payloadMaxBytesForScope(scope);
  if (new TextEncoder().encode(raw).length > maxBytes) {
    return NextResponse.json(
      { error: 'Ошибка валидации', fields: { payload: `Не больше ${Math.floor(maxBytes / 1024)} КБ` } },
      { status: 400 },
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Некорректный JSON' }, { status: 400 });
  }

  // схема payload и проверка rev — по имени scope («Обзор» — {v,labels}, экраны — {v:2,screens})
  const parsed = parseLayoutPut(scope, body);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: 'Ошибка валидации', fields: toLayoutFieldErrors(parsed.error) },
      { status: 400 },
    );
  }

  try {
    const result = saveEditorLayout(scope, OWNER, JSON.stringify(parsed.payload), parsed.rev);
    if (result !== 'saved') {
      // 409: отдаём актуальные rev и payload — клиент предложит «Взять актуальный»
      const row = getEditorLayout(scope, OWNER);
      return NextResponse.json(
        { error: 'Вид уже изменён', rev: row?.rev ?? 0, payload: row ? JSON.parse(row.payload) : null },
        { status: 409 },
      );
    }
    const row = getEditorLayout(scope, OWNER);
    return NextResponse.json({ scope, rev: row?.rev ?? 1, updatedAt: row?.updatedAt ?? '' });
  } catch (e) {
    console.error('Не удалось сохранить вид экрана', e);
    return NextResponse.json({ error: 'Не удалось сохранить вид' }, { status: 500 });
  }
}
