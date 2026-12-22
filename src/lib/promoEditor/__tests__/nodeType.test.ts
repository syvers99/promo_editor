import test from 'node:test';
import assert from 'node:assert/strict';
import { arrayShowsItemCards, convertValueToType, isEmptyNodeValue, isLossyTypeChange } from '../nodeType.ts';
import type { JsonValue } from '../types.ts';

test('isEmptyNodeValue: пустое = нечего терять, 0 и false — данные', () => {
  for (const v of [undefined, null, '', {}, []] as const) assert.equal(isEmptyNodeValue(v), true, JSON.stringify(v));
  for (const v of [0, false, '0', { a: 1 }, [null]] as JsonValue[]) assert.equal(isEmptyNodeValue(v), false, JSON.stringify(v));
});

test('convertValueToType: пустое значение приводится к пустоте нового типа, а не считается битым', () => {
  assert.deepEqual(convertValueToType('', 'array'), []);
  assert.deepEqual(convertValueToType('', 'object'), {});
  assert.equal(convertValueToType('', 'number'), 0);
  assert.equal(convertValueToType('', 'integer'), 0);
  assert.equal(convertValueToType('', 'boolean'), false);
  assert.equal(convertValueToType('', 'string'), '');
  assert.equal(convertValueToType(null, 'array') && Array.isArray(convertValueToType(null, 'array')), true);
});

test('convertValueToType: скаляры конвертируются как раньше, неконвертируемое отдаёт null', () => {
  assert.equal(convertValueToType('12', 'number'), 12);
  assert.equal(convertValueToType('12.5', 'integer'), 12.5);
  assert.equal(convertValueToType('abc', 'number'), null);
  assert.equal(convertValueToType(true, 'string'), 'true');
  assert.equal(convertValueToType('true', 'boolean'), true);
  assert.equal(convertValueToType('abc', 'boolean'), null);
  assert.equal(convertValueToType(7, 'integer'), 7);
});

test('isLossyTypeChange: пустой узел в подтверждении не нуждается (ложное «будут удалены»)', () => {
  for (const v of [undefined, null, '', {}, []] as const) {
    for (const t of ['string', 'number', 'boolean', 'null', 'object', 'array'] as const) {
      assert.equal(isLossyTypeChange(v, t), false, `${JSON.stringify(v)} → ${t}`);
    }
  }
});

test('isLossyTypeChange: содержимое под ударом — подтверждение нужно (AC5)', () => {
  assert.equal(isLossyTypeChange({ a: 1 }, 'string'), true);
  assert.equal(isLossyTypeChange([1], 'object'), true);
  assert.equal(isLossyTypeChange('abc', 'array'), true); // скаляр со значением → структура
  assert.equal(isLossyTypeChange('abc', 'number'), true); // неконвертируемый скаляр
});

test('isLossyTypeChange: безобидные переходы подтверждение не показывают', () => {
  assert.equal(isLossyTypeChange('abc', 'string'), false);
  assert.equal(isLossyTypeChange('12', 'number'), false);
  assert.equal(isLossyTypeChange(12, 'integer'), false);
  assert.equal(isLossyTypeChange(12, 'number'), false);
  assert.equal(isLossyTypeChange(true, 'boolean'), false);
  assert.equal(isLossyTypeChange(true, 'string'), false);
});

test('arrayShowsItemCards: непустой массив — как раньше, по содержимому', () => {
  assert.equal(arrayShowsItemCards([1, 2]), false);
  assert.equal(arrayShowsItemCards(['a', null]), false);
  assert.equal(arrayShowsItemCards([{ a: 1 }]), true);
  assert.equal(arrayShowsItemCards([[1]]), true);
  assert.equal(arrayShowsItemCards([1, { a: 1 }]), true); // разношёрстный — карточки, как было
});

test('arrayShowsItemCards: пустой массив спрашивает тип элементов у меты (§5.1 ТЗ)', () => {
  assert.equal(arrayShowsItemCards([]), false);
  assert.equal(arrayShowsItemCards([], 'string'), false);
  assert.equal(arrayShowsItemCards([], 'integer'), false);
  assert.equal(arrayShowsItemCards([], 'object'), true);
  assert.equal(arrayShowsItemCards([], 'array'), true);
  // содержимое важнее меты: скальные элементы остаются чипсами
  assert.equal(arrayShowsItemCards(['a'], 'object'), false);
});
