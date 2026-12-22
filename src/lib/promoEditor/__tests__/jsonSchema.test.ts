import test from 'node:test';
import assert from 'node:assert/strict';
import { generateJsonSchema, JSON_SCHEMA_ID } from '../jsonSchema.ts';
import type { MetaMap } from '../nodeMeta.ts';
import type { JsonObject } from '../types.ts';

test('Сценарий 1 спецификации: id(uuid, required) + age(integer, min 0)', () => {
  const doc: JsonObject = {
    payload: { user: { id: '550e8400-e29b-41d4-a716-446655440000', age: 30 } },
  };
  const meta: MetaMap = {
    'payload.user.id': { required: true, format: 'uuid' },
    'payload.user.age': { integer: true, min: 0 },
  };
  const schema = generateJsonSchema(doc, meta);
  assert.equal(schema.$schema, JSON_SCHEMA_ID);
  assert.equal(schema.type, 'object');
  const user = ((schema.properties as JsonObject).payload as JsonObject).properties as JsonObject;
  const u = user.user as JsonObject;
  assert.equal(u.additionalProperties, false);
  assert.deepEqual((u as JsonObject).required, ['id']);
  assert.deepEqual((u.properties as JsonObject).id, { type: 'string', format: 'uuid' });
  assert.deepEqual((u.properties as JsonObject).age, { type: 'integer', minimum: 0 });
});

test('пустые разделы включаются в схему (решение 5 ТЗ)', () => {
  const schema = generateJsonSchema({ metadata: {}, custom: {} }, {});
  assert.deepEqual((schema.properties as JsonObject).metadata, {
    type: 'object',
    properties: {},
    additionalProperties: false,
  });
});

test('required собирается в порядке ключей родителя', () => {
  const doc: JsonObject = { a: 1, b: 2, c: 3 };
  const meta: MetaMap = { c: { required: true }, a: { required: true } };
  const schema = generateJsonSchema(doc, meta);
  assert.deepEqual(schema.required, ['a', 'c']);
});

test('default и description из меты', () => {
  const doc: JsonObject = { name: 'x', on: true };
  const meta: MetaMap = { name: { default: 'x', desc: 'имя' }, on: { default: false } };
  const schema = generateJsonSchema(doc, meta);
  const p = schema.properties as JsonObject;
  assert.deepEqual(p.name, { type: 'string', description: 'имя', default: 'x' });
  assert.deepEqual(p.on, { type: 'boolean', default: false });
});

test('массив примитивов: items из меты элементов [*]', () => {
  const doc: JsonObject = { tags: ['a', 'b'] };
  const meta: MetaMap = { tags: { minItems: 1, unique: true }, 'tags.*': { format: 'email' } };
  const schema = generateJsonSchema(doc, meta);
  const tags = (schema.properties as JsonObject).tags as JsonObject;
  assert.deepEqual(tags.items, { type: 'string', format: 'email' });
  assert.equal(tags.minItems, 1);
  assert.equal(tags.uniqueItems, true);
});

test('массив объектов: union ключей + required из меты [*].key, пустой массив по itemType', () => {
  const doc: JsonObject = { servers: [{ host: 'h1', port: 80 }, { host: 'h2', tls: true }] };
  const meta: MetaMap = { 'servers.*.host': { required: true } };
  const schema = generateJsonSchema(doc, meta);
  const items = ((schema.properties as JsonObject).servers as JsonObject).items as JsonObject;
  assert.equal(items.type, 'object');
  assert.deepEqual(Object.keys(items.properties as JsonObject), ['host', 'port', 'tls']);
  assert.deepEqual(items.required, ['host']);

  const empty: JsonObject = { servers: [] };
  const meta2: MetaMap = { servers: { itemType: 'object' } };
  const items2 = ((generateJsonSchema(empty, meta2).properties as JsonObject).servers as JsonObject).items as JsonObject;
  assert.deepEqual(items2, { type: 'object', properties: {}, additionalProperties: false });
});

test('null даёт {"type":"null"}', () => {
  const schema = generateJsonSchema({ v: null }, {});
  assert.deepEqual((schema.properties as JsonObject).v, { type: 'null' });
});
