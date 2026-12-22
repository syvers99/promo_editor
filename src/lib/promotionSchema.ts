import { z } from 'zod';
import {
  compileDocument,
  isPlainJsonObject,
  SCREEN_ID_RE,
  SCREEN_TITLE_MAX_LENGTH,
} from './promoEditor/documentScreens.ts';
import type { JsonObject } from './promoEditor/types.ts';

const DATETIME_RE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

// Приводит входящее дата-время к формату БД: UTC с точностью до секунды.
// Без часового пояса значение считается UTC.
function toIsoSeconds(value: string): string {
  let s = value.trim().replace(' ', 'T');
  if (!/Z|[+-]\d{2}:?\d{2}$/.test(s)) s += 'Z';
  const date = new Date(s);
  return `${date.toISOString().slice(0, 19)}Z`;
}

function datetimeField() {
  return z
    .string()
    .regex(DATETIME_RE, 'Ожидается дата в формате ISO 8601, например 2026-01-01T00:00:00Z')
    .transform(toIsoSeconds)
    .nullable()
    .optional();
}

function jsonDeepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, idx) => jsonDeepEqual(item, b[idx]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const keysA = Object.keys(objA);
    const keysB = Object.keys(objB);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((key) => Object.prototype.hasOwnProperty.call(objB, key) && jsonDeepEqual(objA[key], objB[key]));
  }
  return false;
}

export const promotionDocumentScreenSchema = z.object({
  screenId: z
    .string({ message: 'screenId должен быть строкой' })
    .regex(SCREEN_ID_RE, 'screenId должен содержать 1–64 символа: латиница, цифры, _ или -'),
  title: z
    .string({ message: 'Укажите название экрана' })
    .trim()
    .min(1, 'Название экрана не может быть пустым')
    .max(SCREEN_TITLE_MAX_LENGTH, `Название экрана не длиннее ${SCREEN_TITLE_MAX_LENGTH} символов`),
  content: z
    .custom<JsonObject | null>(
      (value) => value === null || isPlainJsonObject(value),
      { message: 'Содержимое экрана должно быть JSON-объектом или null' },
    ),
});

export const promotionDocumentSchema = z
  .object({
    v: z.literal(1, { message: 'Поддерживается только версия документа v: 1' }),
    screens: z.array(promotionDocumentScreenSchema, { message: 'screens должен быть массивом экранов' }),
  })
  .superRefine((doc, ctx) => {
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();

    doc.screens.forEach((screen, index) => {
      if (seenIds.has(screen.screenId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['screens', index, 'screenId'],
          message: `Дублирующийся screenId: ${screen.screenId}`,
        });
      } else {
        seenIds.add(screen.screenId);
      }

      if (seenTitles.has(screen.title)) {
        ctx.addIssue({
          code: 'custom',
          path: ['screens', index, 'title'],
          message: `Экран с названием «${screen.title}» уже существует`,
        });
      } else {
        seenTitles.add(screen.title);
      }
    });

    const { conflicts } = compileDocument(doc.screens);
    if (conflicts.length > 0) {
      const details = conflicts
        .map((c) => `«${c.key}» (${c.screens.map((s) => s.title).join(', ')})`)
        .join('; ');
      ctx.addIssue({
        code: 'custom',
        path: ['screens'],
        message: `Конфликт корневых ключей между экранами: ${details}`,
      });
    }
  });

const promotionBaseFields = {
  type: z.string({ message: 'Укажите тип' }).trim().min(1, 'Укажите тип').max(50, 'Не длиннее 50 символов'),
  name: z.string({ message: 'Укажите название' }).trim().min(1, 'Укажите название').max(255, 'Не длиннее 255 символов'),
  description: z.string({ message: 'Укажите описание' }).trim().min(1, 'Укажите описание').max(255, 'Не длиннее 255 символов'),
  channel: z.string({ message: 'Укажите канал' }).trim().min(1, 'Укажите канал').max(10, 'Не длиннее 10 символов'),
  settings: z
    .string({ message: 'settings — JSON-строка' })
    .min(1, 'settings — JSON-строка')
    .refine(
      (value) => {
        try {
          JSON.parse(value);
          return true;
        } catch {
          return false;
        }
      },
      { message: 'settings должен быть корректной JSON-строкой' },
    ),
  class: z.string({ message: 'Укажите class' }).trim().min(1, 'Укажите class'),
  active: z.boolean().optional(),
  duration: z.number().int('Целое число дней').min(1, 'Не меньше 1 дня').nullable().optional(),
  start_datetime: datetimeField(),
  end_datetime: datetimeField(),
  priority: z.number().int('Целый приоритет').optional(),
  campaign: z.string().trim().max(50, 'Не длиннее 50 символов').nullable().optional(),
  technical_description: z.string().trim().max(255, 'Не длиннее 255 символов').nullable().optional(),
  join_start_datetime: datetimeField(),
  join_end_datetime: datetimeField(),
  extended_description: z.string().trim().max(255, 'Не длиннее 255 символов').nullable().optional(),
  auto_consent: z.boolean().optional(),
  version: z.number().int('Целая версия').optional(),
  document: promotionDocumentSchema.nullable().optional(),
};

function checkSettingsDocumentConsistency(
  value: { settings?: string; document?: z.infer<typeof promotionDocumentSchema> | null },
  ctx: z.RefinementCtx,
): void {
  if (!value.document || value.settings === undefined) return;
  let parsedSettings: unknown;
  try {
    parsedSettings = JSON.parse(value.settings);
  } catch {
    return;
  }
  const { doc, conflicts } = compileDocument(value.document.screens);
  if (conflicts.length > 0) return;
  if (!jsonDeepEqual(parsedSettings, doc)) {
    ctx.addIssue({
      code: 'custom',
      path: ['document'],
      message: 'Поле settings не совпадает со скомпилированным документом document.screens',
    });
  }
}

export const promotionCreateSchema = z
  .object(promotionBaseFields)
  .superRefine((value, ctx) => {
    checkSettingsDocumentConsistency(value, ctx);
  });

export const promotionUpdateSchema = z
  .object(promotionBaseFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'Нет полей для обновления' })
  .superRefine((value, ctx) => {
    checkSettingsDocumentConsistency(value, ctx);
  });

export type PromotionCreateInput = z.infer<typeof promotionCreateSchema>;
export type PromotionUpdateInput = z.infer<typeof promotionUpdateSchema>;

export function toPromotionFieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === 'string' && !result[key]) result[key] = issue.message;
  }
  return result;
}
