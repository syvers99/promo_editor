import test from 'node:test';
import assert from 'node:assert/strict';
import { blankDoc, metaIssues, metaPath, pruneMetaForType, remapMeta } from '../nodeMeta.ts';
import type { MetaMap } from '../nodeMeta.ts';

test('blankDoc: 5 пустых корневых разделов (спецификация newjson.md §2.1)', () => {
  assert.deepEqual(Object.keys(blankDoc()), ['metadata', 'payload', 'settings', 'audit', 'custom']);
  assert.deepEqual(blankDoc().payload, {});
});

test('metaPath: индексы массивов нормализуются в *', () => {
  assert.equal(metaPath(['settings', 'servers', 1, 'host']), 'settings.servers.*.host');
  assert.equal(metaPath(['a']), 'a');
  assert.equal(metaPath([]), '');
});

test('remapMeta: переименование ключа переписывает префикс поддерева', () => {
  const meta: MetaMap = {
    settings: { required: true },
    'settings.servers': { itemType: 'object' },
    'settings.servers.*.host': { format: 'uri' },
    payload: { desc: 'x' },
  };
  const next = remapMeta(meta, ['settings'], ['data']);
  assert.deepEqual(Object.keys(next).sort(), ['data', 'data.servers', 'data.servers.*.host', 'payload']);
  assert.deepEqual(next['data.servers.*.host'], { format: 'uri' });
  assert.deepEqual(next['payload'], { desc: 'x' });
});

test('remapMeta: переименование не задевает ключей-«соседей» с общим префиксом-строкой', () => {
  const meta: MetaMap = { settingz: { desc: 'не наш' }, settings: { required: true }, 'settings.a': { min: 1 } };
  const next = remapMeta(meta, ['settings'], ['core']);
  assert.ok('settingz' in next);
  assert.ok(!('settings' in next));
  assert.deepEqual(next['core.a'], { min: 1 });
});

test('remapMeta: удаление вычищает поддерево', () => {
  const meta: MetaMap = { a: { required: true }, 'a.b': { min: 0 }, c: {} };
  const next = remapMeta(meta, ['a'], null);
  assert.deepEqual(Object.keys(next), ['c']);
});

test('remapMeta: удаление элемента массива — no-op (метка элементов общая)', () => {
  const meta: MetaMap = { 'servers.*.host': { format: 'uri' } };
  assert.equal(remapMeta(meta, ['servers', 0], null), meta);
});

test('pruneMetaForType: остаются только совместимые с типом поля', () => {
  const m = {
    required: true,
    desc: 'd',
    format: 'uuid' as const,
    integer: true,
    min: 1,
    minItems: 2,
    itemType: 'object' as const,
    default: 'x',
  };
  assert.deepEqual(pruneMetaForType(m, 'string'), { required: true, desc: 'd', format: 'uuid', default: 'x' });
  assert.deepEqual(pruneMetaForType(m, 'number'), { required: true, desc: 'd', integer: true, min: 1 });
  assert.deepEqual(pruneMetaForType(m, 'array'), { required: true, desc: 'd', minItems: 2, itemType: 'object' });
  assert.deepEqual(pruneMetaForType(m, 'null'), { required: true, desc: 'd' });
});

test('metaIssues: integer/drobno, границы, формат, длина', () => {
  assert.deepEqual(metaIssues(3.5, { integer: true }), ['integer: значение должно быть целым']);
  assert.deepEqual(metaIssues(-1, { min: 0 }), ['меньше минимума 0']);
  assert.deepEqual(metaIssues('nope', { format: 'uuid' }), ['uuid: неверный формат']);
  assert.deepEqual(metaIssues('550e8400-e29b-41d4-a716-446655440000', { format: 'uuid' }), []);
  assert.deepEqual(metaIssues('ab', { minLen: 3 }), ['длина меньше минимума 3']);
  assert.deepEqual(metaIssues('', { required: true }), ['обязательное поле не заполнено']);
  assert.deepEqual(metaIssues(4, { multipleOf: 3 }), ['не кратно 3']);
  assert.deepEqual(metaIssues(9, { multipleOf: 3 }), []);
});

test('metaIssues: замечания массива', () => {
  assert.deepEqual(metaIssues([1, 1], { unique: true }), ['unique: есть повторяющиеся элементы']);
  assert.deepEqual(metaIssues([], { minItems: 1 }), ['элементов меньше минимума 1']);
  assert.deepEqual(metaIssues([1, 2], { maxItems: 1 }), ['элементов больше максимума 1']);
});
