import { NextResponse } from 'next/server';
import { applicationSchema, toFieldErrors } from '@/lib/applicationSchema';
import { createApplication } from '@/lib/db';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Некорректный JSON' }, { status: 400 });
  }

  const parsed = applicationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Ошибка валидации', fields: toFieldErrors(parsed.error) }, { status: 400 });
  }

  try {
    const { id } = createApplication(parsed.data);
    return NextResponse.json({ id, status: 'created' }, { status: 201 });
  } catch (e) {
    console.error('Не удалось сохранить заявку', e);
    return NextResponse.json({ error: 'Не удалось сохранить заявку' }, { status: 500 });
  }
}
