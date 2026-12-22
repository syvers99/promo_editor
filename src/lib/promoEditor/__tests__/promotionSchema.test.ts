import test from 'node:test';
import assert from 'node:assert/strict';
import {
  promotionCreateSchema,
  promotionDocumentSchema,
  promotionUpdateSchema,
  toPromotionFieldErrors,
} from '../../promotionSchema.ts';

function validBasePayload() {
  return {
    type: 'discount',
    name: 'Тестовая акция',
    description: 'Описание акции',
    channel: 'web',
    class: 'PromoClass',
    settings: JSON.stringify({ meta: { title: 'Hi' }, rules: { min: 1 } }),
  };
}

test('promotionDocumentSchema: принимает валидный документ v: 1 и пустые экраны', () => {
  const parsed = promotionDocumentSchema.safeParse({
    v: 1,
    screens: [
      { screenId: 'settings', title: 'Настройки', content: { meta: { title: 'Hi' } } },
      { screenId: 'empty_screen', title: 'Пустой', content: null },
    ],
  });
  assert.equal(parsed.success, true);
});

test('promotionDocumentSchema: отклоняет массив в content, невалидный screenId, дубликаты title/screenId и конфликт ключей (TD-T10)', () => {
  const badContent = promotionDocumentSchema.safeParse({
    v: 1,
    screens: [{ screenId: 's1', title: 'Экран', content: [1, 2] }],
  });
  assert.equal(badContent.success, false);

  const badId = promotionDocumentSchema.safeParse({
    v: 1,
    screens: [{ screenId: 'bad id!', title: 'Экран', content: null }],
  });
  assert.equal(badId.success, false);

  const dupTitle = promotionDocumentSchema.safeParse({
    v: 1,
    screens: [
      { screenId: 's1', title: 'Экран', content: null },
      { screenId: 's2', title: '  Экран  ', content: null },
    ],
  });
  assert.equal(dupTitle.success, false);

  // Case-sensitive: разные регистры разрешены
  const diffCase = promotionDocumentSchema.safeParse({
    v: 1,
    screens: [
      { screenId: 's1', title: 'Экран', content: null },
      { screenId: 's2', title: 'экран', content: null },
    ],
  });
  assert.equal(diffCase.success, true);

  const dupKey = promotionDocumentSchema.safeParse({
    v: 1,
    screens: [
      { screenId: 's1', title: 'Первый', content: { a: 1 } },
      { screenId: 's2', title: 'Второй', content: { a: 2 } },
    ],
  });
  assert.equal(dupKey.success, false);
});

test('promotionCreateSchema: проверяет консистентность settings и document (TD-T10)', () => {
  const ok = promotionCreateSchema.safeParse({
    ...validBasePayload(),
    document: {
      v: 1,
      screens: [
        { screenId: 's1', title: 'Настройки', content: { meta: { title: 'Hi' } } },
        { screenId: 's2', title: 'Правила', content: { rules: { min: 1 } } },
      ],
    },
  });
  assert.equal(ok.success, true);

  const mismatch = promotionCreateSchema.safeParse({
    ...validBasePayload(),
    document: {
      v: 1,
      screens: [{ screenId: 's1', title: 'Настройки', content: { meta: { title: 'Other' } } }],
    },
  });
  assert.equal(mismatch.success, false);
  if (!mismatch.success) {
    const fields = toPromotionFieldErrors(mismatch.error);
    assert.ok(fields.document);
  }
});

test('promotionUpdateSchema: допускает частичный PATCH { active: false } и проверяет консистентность при передаче обоих полей', () => {
  const partialActive = promotionUpdateSchema.safeParse({ active: false });
  assert.equal(partialActive.success, true);

  const emptyPatch = promotionUpdateSchema.safeParse({});
  assert.equal(emptyPatch.success, false);

  const inconsistentPatch = promotionUpdateSchema.safeParse({
    settings: JSON.stringify({ a: 1 }),
    document: {
      v: 1,
      screens: [{ screenId: 's1', title: 'Экран', content: { a: 2 } }],
    },
  });
  assert.equal(inconsistentPatch.success, false);

  const consistentPatch = promotionUpdateSchema.safeParse({
    settings: JSON.stringify({ a: 1 }),
    document: {
      v: 1,
      screens: [{ screenId: 's1', title: 'Экран', content: { a: 1 } }],
    },
  });
  assert.equal(consistentPatch.success, true);
});
