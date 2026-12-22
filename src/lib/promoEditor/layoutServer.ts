import 'server-only';
import type { ZodType } from 'zod';
import { getEditorLayouts } from '@/lib/db';
import {
  NAME_LAYOUT_SCOPE,
  OVERVIEW_LAYOUT_SCOPE,
  PARAMS_LAYOUT_SCOPE,
  SCREENS_LAYOUT_SCOPE,
  layoutPayloadSchema,
  overviewLayoutSchema,
  screensPayloadSchema,
  type GlobalLayouts,
  type InitialLayout,
} from './layoutSchema';

type LayoutRow = { payload: string; rev: number; updatedAt: string };

/**
 * Одна строка `editor_layout` → сид scope'а; битая строка или сбой — `null` («вида нет»),
 * экран откроется дефолтом схемы, красных ошибок клиент не увидит (паттерн прежнего `readLayout`).
 */
function pickLayout<T>(schema: ZodType<T>, row: LayoutRow | undefined, scope: string): InitialLayout<T> | null {
  if (!row) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(row.payload));
    if (parsed.success) return { payload: parsed.data, rev: row.rev };
    console.error(`Повреждённый payload вида ${scope} — открываем дефолт`);
  } catch (e) {
    console.error(`Не удалось разобрать payload вида ${scope} — открываем дефолт`, e);
  }
  return null;
}

/**
 * Стартовый вид всех глобальных экранов для серверного компонента страницы: один SELECT
 * вместо четырёх readLayout (А-7), первый рендер сразу с кастомными настройками.
 * Битая строка или сбой БД — это `null` («вида нет»), экран откроется дефолтом схемы;
 * красных ошибок клиент не увидит. Схема payload своя на scope: «Обзор» — {v, labels},
 * экраны документов — {v:2, screens}.
 *
 * `promo-editor:screens` обязан быть здесь: GET этого scope клиентом не вызывается
 * (`fetchLayout` нигде не используется), так что SSR-сид — единственный канал глобального вида
 * экранов в create-режиме (ТЗ §8.3).
 */
export function readAllLayouts(): GlobalLayouts {
  const out: GlobalLayouts = { params: null, name: null, overview: null, screens: null };
  let rows: Record<string, LayoutRow>;
  try {
    rows = getEditorLayouts([PARAMS_LAYOUT_SCOPE, NAME_LAYOUT_SCOPE, OVERVIEW_LAYOUT_SCOPE, SCREENS_LAYOUT_SCOPE]);
  } catch (e) {
    console.error('Не удалось прочитать стартовый вид экранов, открываем дефолты', e);
    return out;
  }
  return {
    params: pickLayout(layoutPayloadSchema, rows[PARAMS_LAYOUT_SCOPE], PARAMS_LAYOUT_SCOPE),
    name: pickLayout(layoutPayloadSchema, rows[NAME_LAYOUT_SCOPE], NAME_LAYOUT_SCOPE),
    overview: pickLayout(overviewLayoutSchema, rows[OVERVIEW_LAYOUT_SCOPE], OVERVIEW_LAYOUT_SCOPE),
    screens: pickLayout(screensPayloadSchema, rows[SCREENS_LAYOUT_SCOPE], SCREENS_LAYOUT_SCOPE),
  };
}
