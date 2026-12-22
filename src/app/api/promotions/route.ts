import { NextResponse } from 'next/server';
import { promotionCreateSchema, toPromotionFieldErrors } from '@/lib/promotionSchema';
import { createPromotion, getPromotion, listPromotions } from '@/lib/db';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const active = new URL(request.url).searchParams.get('active');
  let filter: { active?: boolean } = {};
  if (active !== null) {
    if (active !== 'true' && active !== 'false') {
      return NextResponse.json({ error: 'Параметр active должен быть true или false' }, { status: 400 });
    }
    filter = { active: active === 'true' };
  }

  try {
    return NextResponse.json(listPromotions(filter));
  } catch (e) {
    console.error('Не удалось получить список промоакций', e);
    return NextResponse.json({ error: 'Не удалось получить список промоакций' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Некорректный JSON' }, { status: 400 });
  }

  const parsed = promotionCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Ошибка валидации', fields: toPromotionFieldErrors(parsed.error) },
      { status: 400 },
    );
  }

  try {
    const { id } = createPromotion(parsed.data);
    return NextResponse.json(getPromotion(id), { status: 201 });
  } catch (e) {
    console.error('Не удалось сохранить промоакцию', e);
    return NextResponse.json({ error: 'Не удалось сохранить промоакцию' }, { status: 500 });
  }
}
