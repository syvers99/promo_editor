import type {
  DocumentScreenState,
  JsonObject,
  JsonValue,
  PromotionDocumentPayload,
  RootKeyConflict,
} from './types.ts';

export const SCREEN_TITLE_MAX_LENGTH = 50;
export const SCREEN_ID_RE = /^[\w-]{1,64}$/;

const DEFAULT_SCREEN_TITLE = 'Экран';
const RESERVED_SCREEN_IDS = new Set(['__overview', '__params', '__save']);

/** Проверяет, что значение — обычный JSON-объект (не null, не массив, не примитив). */
export function isPlainJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Генерирует уникальный идентификатор экрана, совместимый с `SAFE_ID` (`/^[\\w-]{1,64}$/`).
 * Детерминированно подбирает `screen_1`, `screen_2`, ... (или с переданным префиксом) без коллизий.
 */
export function generateScreenId(existingIds: Iterable<string>, preferredPrefix = 'screen'): string {
  const used = new Set(existingIds);
  const rawBase = preferredPrefix.replace(/[^\w-]/g, '_').slice(0, 48) || 'screen';
  const base = RESERVED_SCREEN_IDS.has(rawBase) ? 'screen' : rawBase;

  if (!used.has(base) && !RESERVED_SCREEN_IDS.has(base) && SCREEN_ID_RE.test(base)) {
    return base;
  }

  let index = 1;
  while (true) {
    const suffix = `_${index}`;
    const candidate = `${base.slice(0, 64 - suffix.length)}${suffix}`;
    if (!used.has(candidate) && !RESERVED_SCREEN_IDS.has(candidate) && SCREEN_ID_RE.test(candidate)) {
      return candidate;
    }
    index += 1;
  }
}

/**
 * Генерирует уникальное название нового экрана: «Экран», затем «Экран 2», «Экран 3», ...
 * Сравнение регистрозависимое по trimmed-строкам.
 */
export function generateUniqueScreenTitle(screens: readonly Pick<DocumentScreenState, 'title'>[]): string {
  const existingTitles = new Set(screens.map((s) => s.title.trim()));
  if (!existingTitles.has(DEFAULT_SCREEN_TITLE)) {
    return DEFAULT_SCREEN_TITLE;
  }
  let index = 2;
  while (true) {
    const candidate = `${DEFAULT_SCREEN_TITLE} ${index}`;
    if (!existingTitles.has(candidate)) {
      return candidate;
    }
    index += 1;
  }
}

/**
 * Валидирует название экрана:
 * - непустое после `trim()`;
 * - длина 1..50 символов;
 * - уникальное среди остальных экранов (case-sensitive).
 */
export function validateScreenTitle(
  title: string,
  screens: readonly Pick<DocumentScreenState, 'screenId' | 'title'>[],
  currentScreenId?: string,
): { ok: true; title: string } | { ok: false; error: string } {
  const trimmed = title.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Название экрана не может быть пустым' };
  }
  if (trimmed.length > SCREEN_TITLE_MAX_LENGTH) {
    return { ok: false, error: `Название экрана не должно превышать ${SCREEN_TITLE_MAX_LENGTH} символов` };
  }
  const duplicate = screens.find(
    (screen) => screen.screenId !== currentScreenId && screen.title.trim() === trimmed,
  );
  if (duplicate) {
    return { ok: false, error: `Экран с названием «${trimmed}» уже существует` };
  }
  return { ok: true, title: trimmed };
}

/** Добавляет пустой экран в конец списка с уникальными `screenId` и `title`. */
export function addEmptyScreen(screens: readonly DocumentScreenState[]): {
  screens: DocumentScreenState[];
  added: DocumentScreenState;
} {
  const screenId = generateScreenId(screens.map((s) => s.screenId));
  const title = generateUniqueScreenTitle(screens);
  const added: DocumentScreenState = { screenId, title, content: null };
  return {
    screens: [...screens, added],
    added,
  };
}

/** Переименовывает экран после проверки уникальности и длины заголовка. */
export function renameScreen(
  screens: readonly DocumentScreenState[],
  screenId: string,
  newTitle: string,
): { ok: true; screens: DocumentScreenState[] } | { ok: false; error: string } {
  const targetIndex = screens.findIndex((s) => s.screenId === screenId);
  if (targetIndex === -1) {
    return { ok: false, error: 'Экран не найден' };
  }
  const check = validateScreenTitle(newTitle, screens, screenId);
  if (!check.ok) return check;

  const next = screens.map((screen, index) =>
    index === targetIndex ? { ...screen, title: check.title } : screen,
  );
  return { ok: true, screens: next };
}

/** Перемещает экран с `fromIndex` на `toIndex` без мутации исходного массива. */
export function reorderScreens(
  screens: readonly DocumentScreenState[],
  fromIndex: number,
  toIndex: number,
): DocumentScreenState[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= screens.length ||
    toIndex >= screens.length
  ) {
    return [...screens];
  }
  const next = [...screens];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/** Удаляет экран по `screenId` (допускает удаление любого экрана вплоть до `[]`). */
export function removeScreen(
  screens: readonly DocumentScreenState[],
  screenId: string,
): DocumentScreenState[] {
  return screens.filter((s) => s.screenId !== screenId);
}

/**
 * Валидирует сырой текст JSON-редактора экрана:
 * - пустая/пробельная строка → `{ ok: true, content: null }`;
 * - валидный JSON-объект `{...}` → `{ ok: true, content }`;
 * - синтаксическая ошибка или не-объект (массив, примитив, `null`) → `{ ok: false, error }`.
 */
export function validateScreenJsonText(
  rawText: string,
): { ok: true; content: JsonObject | null } | { ok: false; error: string } {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return { ok: true, content: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Синтаксическая ошибка JSON';
    return { ok: false, error: `Некорректный JSON: ${message}` };
  }
  if (!isPlainJsonObject(parsed)) {
    return {
      ok: false,
      error: 'Содержимое экрана должно быть JSON-объектом ({...}), а не массивом, примитивом или null',
    };
  }
  return { ok: true, content: parsed };
}

/** Форматирует текст JSON-экрана с отступом 2 пробела, если он валиден. */
export function formatScreenJsonText(
  rawText: string,
): { ok: true; text: string; content: JsonObject | null } | { ok: false; error: string } {
  const validated = validateScreenJsonText(rawText);
  if (!validated.ok) return validated;
  if (validated.content === null) {
    return { ok: true, text: '', content: null };
  }
  return {
    ok: true,
    text: JSON.stringify(validated.content, null, 2),
    content: validated.content,
  };
}

/**
 * Собирает итоговый JSON-объект документа из упорядоченного списка экранов.
 * Выявляет конфликты корневых ключей между разными экранами.
 */
export function compileDocument(
  screens: readonly Pick<DocumentScreenState, 'screenId' | 'title' | 'content'>[],
): { doc: JsonObject; conflicts: RootKeyConflict[] } {
  const doc: JsonObject = {};
  const ownersByKey = new Map<string, Array<{ screenId: string; title: string }>>();

  for (const screen of screens) {
    if (!screen.content) continue;
    for (const [key, value] of Object.entries(screen.content)) {
      const owners = ownersByKey.get(key);
      if (owners) {
        owners.push({ screenId: screen.screenId, title: screen.title });
      } else {
        ownersByKey.set(key, [{ screenId: screen.screenId, title: screen.title }]);
        doc[key] = value as JsonValue;
      }
    }
  }

  const conflicts: RootKeyConflict[] = [];
  for (const [key, owners] of ownersByKey.entries()) {
    if (owners.length > 1) {
      conflicts.push({ key, screens: owners });
    }
  }

  return { doc, conflicts };
}

/** Сериализует состояние экранов в канонический payload версии 1 для БД и API. */
export function toPromotionDocumentPayload(
  screens: readonly DocumentScreenState[],
): PromotionDocumentPayload {
  return {
    v: 1,
    screens: screens.map((screen) => ({
      screenId: screen.screenId,
      title: screen.title.trim(),
      content: screen.content,
    })),
  };
}
