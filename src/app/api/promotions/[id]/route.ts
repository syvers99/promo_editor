import { NextResponse } from 'next/server';
import { promotionUpdateSchema, toPromotionFieldErrors } from '@/lib/promotionSchema';
import { deletePromotion, getPromotion, updatePromotion } from '@/lib/db';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

function notFound() {
  return NextResponse.json({ error: 'Промоакция не найдена' }, { status: 404 });
}

async function parseId(context: Context): Promise<number | null> {
  const { id } = await context.params;
  const parsed = Number(id);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(_request: Request, context: Context) {
  const id = await parseId(context);
  if (id === null) {
    return NextResponse.json({ error: 'Некорректный идентификатор' }, { status: 400 });
  }

  try {
    const promotion = getPromotion(id);
    return promotion ? NextResponse.json(promotion) : notFound();
  } catch (e) {
    console.error('Не удалось получить промоакцию', e);
    return NextResponse.json({ error: 'Не удалось получить промоакцию' }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: Context) {
  const id = await parseId(context);
  if (id === null) {
    return NextResponse.json({ error: 'Некорректный идентификатор' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Некорректный JSON' }, { status: 400 });
  }

  const parsed = promotionUpdateSchema.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues;
    if (issues.length === 1 && issues[0].path.length === 0) {
      return NextResponse.json({ error: issues[0].message }, { status: 400 });
    }
    return NextResponse.json(
      { error: 'Ошибка валидации', fields: toPromotionFieldErrors(parsed.error) },
      { status: 400 },
    );
  }

  try {
    const promotion = updatePromotion(id, parsed.data);
    return promotion ? NextResponse.json(promotion) : notFound();
  } catch (e) {
    console.error('Не удалось обновить промоакцию', e);
    return NextResponse.json({ error: 'Не удалось обновить промоакцию' }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: Context) {
  const id = await parseId(context);
  if (id === null) {
    return NextResponse.json({ error: 'Некорректный идентификатор' }, { status: 400 });
  }

  try {
    return deletePromotion(id) ? new NextResponse(null, { status: 204 }) : notFound();
  } catch (e) {
    console.error('Не удалось удалить промоакцию', e);
    return NextResponse.json({ error: 'Не удалось удалить промоакцию' }, { status: 500 });
  }
}
