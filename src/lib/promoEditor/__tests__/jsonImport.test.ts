import test from 'node:test';
import assert from 'node:assert/strict';
import { IMPORT_MAX_DEPTH, parseImport } from '../jsonImport.ts';

test('корректный объект проходит', () => {
  const r = parseImport('{"a": {"b": [1, 2]}, "c": null}');
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.nodes, 5);
});

test('невалидный JSON — сообщение с текстом ошибки парсера', () => {
  const r = parseImport('{"a": }');
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /^Некорректный JSON/);
});

test('корень не объект — отказ (ТЗ §9.1)', () => {
  assert.equal(parseImport('[1,2]').ok, false);
  if (!parseImport('[1,2]').ok) assert.equal((parseImport('[1,2]') as { error: string }).error, 'Ожидается JSON-объект верхнего уровня');
  assert.equal(parseImport('42').ok, false);
  assert.equal(parseImport('"str"').ok, false);
});

test('глубина выше лимита — отказ', () => {
  let text = '1';
  for (let i = 0; i <= IMPORT_MAX_DEPTH; i++) text = `{ "k": ${text} }`;
  const r = parseImport(text);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /Слишком большая глубина/);
});
