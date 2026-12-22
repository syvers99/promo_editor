import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyParams } from '../payload.ts';
import {
  hasUnsavedParamChanges,
  parseAndValidateParamsJson,
  validateDateRanges,
} from '../paramsImport.ts';

test('parseAndValidateParamsJson: валидный JSON сбрасывает отсутствующие поля и нормализует типы', () => {
  const raw = JSON.stringify({
    name: 'Весенняя акция',
    type: 'CASHBACK',
    active: true,
    priority: 10,
    duration: '14',
    start_datetime: '2026-05-01T10:00:00Z',
    end_datetime: '2026-05-10T10:00',
    unknown_field: 'ignored',
  });
  const res = parseAndValidateParamsJson(raw);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.params.name, 'Весенняя акция');
  assert.equal(res.params.type, 'CASHBACK');
  assert.equal(res.params.active, true);
  assert.equal(res.params.auto_consent, false);
  assert.equal(res.params.priority, '10');
  assert.equal(res.params.duration, '14');
  assert.equal(res.params.description, '');
  assert.ok(res.params.start_datetime.length > 0);
  assert.equal(res.params.end_datetime, '2026-05-10T10:00');
});

test('parseAndValidateParamsJson: отклоняет невалидный синтаксис и не-объекты', () => {
  assert.equal(parseAndValidateParamsJson('').ok, false);
  assert.equal(parseAndValidateParamsJson('{bad json').ok, false);
  assert.equal(parseAndValidateParamsJson('[]').ok, false);
  assert.equal(parseAndValidateParamsJson('"hello"').ok, false);
});

test('parseAndValidateParamsJson: отклоняет неверные типы, превышение длины и отрицательные числа', () => {
  assert.equal(parseAndValidateParamsJson(JSON.stringify({ name: 123 })).ok, false);
  assert.equal(parseAndValidateParamsJson(JSON.stringify({ active: 'yes' })).ok, false);
  assert.equal(parseAndValidateParamsJson(JSON.stringify({ priority: -1 })).ok, false);
  assert.equal(parseAndValidateParamsJson(JSON.stringify({ priority: 1.5 })).ok, false);
  assert.equal(parseAndValidateParamsJson(JSON.stringify({ type: 'x'.repeat(51) })).ok, false);
  assert.equal(parseAndValidateParamsJson(JSON.stringify({ channel: 'x'.repeat(11) })).ok, false);
  assert.equal(parseAndValidateParamsJson(JSON.stringify({ start_datetime: 'not-a-date' })).ok, false);
});

test('parseAndValidateParamsJson и validateDateRanges: ловят end_datetime < start_datetime', () => {
  const res = parseAndValidateParamsJson(
    JSON.stringify({
      start_datetime: '2026-05-10T10:00',
      end_datetime: '2026-05-01T10:00',
    }),
  );
  assert.equal(res.ok, false);

  const p = emptyParams();
  p.join_start_datetime = '2026-05-10T10:00';
  p.join_end_datetime = '2026-05-09T10:00';
  const errs = validateDateRanges(p);
  assert.ok(errs.join_end_datetime);
  assert.equal(errs.end_datetime, undefined);
});

test('hasUnsavedParamChanges: сравнивает текущие параметры с базовым состоянием', () => {
  const base = emptyParams();
  const same = emptyParams();
  assert.equal(hasUnsavedParamChanges(same, base), false);

  const changed = { ...base, name: 'Новая' };
  assert.equal(hasUnsavedParamChanges(changed, base), true);
});
