import { NextResponse } from 'next/server';
import { PromotionNotFoundError, getPromotionLayouts, upsertPromotionLayouts } from '@/lib/db';
import {
  PROMOTION_LAYOUTS_BODY_MAX_BYTES,
  decodeStoredLayout,
  promotionLayoutsPutSchema,
  toLayoutFieldErrors,
} from '@/lib/promoEditor/layoutSchema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/** id промоакции — только числа (паттерн существующих роутов). */
async function parseId(context: Context): Promise<number | null> {
  const { id } = await context.params;
  return /^\d+$/.test(id) ? Number(id) : null;
}

function badId() {
  return NextResponse.json({ error: 'Некорректный id' }, { status: 400 });
}

function notFound() {
  return NextResponse.json({ error: 'Промоакция не найдена' }, { status: 404 });
}

/** Только собственные настройки промоакции; fallback-цепочка «своя → глобальный → дефолты» — на клиенте (Д-4). */
export async function GET(_request: Request, context: Context) {
  const id = await parseId(context);
  if (id === null) return badId();

  try {
    const rows = getPromotionLayouts(id);
    if (rows === null) return notFound();
    const layouts: Record<string, { payload: unknown; updatedAt: string }> = {};
    for (const row of rows) {
      // битая строка scope'а = «настроек нет» (его нет в ответе), но наблюдаема: NFR-5
      const decoded = decodeStoredLayout(row.scope, row.payload);
      if (decoded.kind === 'bad-json') {
        console.error(`Битый JSON вида промоакции id=${id}, scope=${row.scope} — scope пропущен`);
        continue;
      }
      if (decoded.kind !== 'ok') {
        console.error(`Повреждённый payload вида промоакции id=${id}, scope=${row.scope} — scope пропущен`);
        continue;
      }
      layouts[row.scope] = { payload: decoded.payload, updatedAt: row.updatedAt };
    }
    return NextResponse.json({ layouts });
  } catch (e) {
    console.error('Не удалось получить вид промоакции', e);
    return NextResponse.json({ error: 'Не удалось получить вид промоакции' }, { status: 500 });
  }
}

export async function PUT(request: Request, context: Context) {
  const id = await parseId(context);
  if (id === null) return badId();

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return NextResponse.json({ error: 'Некорректный JSON' }, { status: 400 });
  }
  if (new TextEncoder().encode(raw).length > PROMOTION_LAYOUTS_BODY_MAX_BYTES) {
    return NextResponse.json(
      { error: 'Ошибка валидации', fields: { layouts: `Не больше ${PROMOTION_LAYOUTS_BODY_MAX_BYTES / 1024} КБ` } },
      { status: 400 },
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Некорректный JSON' }, { status: 400 });
  }

  const parsed = promotionLayoutsPutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Ошибка валидации', fields: toLayoutFieldErrors(parsed.error) },
      { status: 400 },
    );
  }

  const rows = Object.entries(parsed.data.layouts).map(([scope, payload]) => ({ scope, payload: JSON.stringify(payload) }));
  try {
    // существование промоакции проверяется в той же транзакции upsert'а (ТЗ §8.2)
    upsertPromotionLayouts(id, rows);
  } catch (e) {
    if (e instanceof PromotionNotFoundError) return notFound();
    console.error('Не удалось сохранить вид промоакции', e);
    return NextResponse.json({ error: 'Не удалось сохранить вид' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, savedAt: new Date().toISOString() });
}
