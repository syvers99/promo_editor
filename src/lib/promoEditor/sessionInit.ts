import { BLANK_META, blankDoc } from './nodeMeta.ts';
import { FIELD_META } from './fieldLabels.ts';
import { screenList } from './fieldMeta.ts';
import { generateScreenId, validateScreenTitle } from './documentScreens.ts';
import type {
  DocumentScreenState,
  JsonObject,
  JsonValue,
  PromotionDocumentPayload,
} from './types.ts';

export type SessionInitMode = 'new-blank' | 'new-doc' | 'template' | 'edit';

export type InitializeEditorSessionInput =
  | {
      mode: 'new-blank';
    }
  | {
      mode: 'new-doc';
    }
  | {
      mode: 'template';
      settings: JsonObject;
      document?: PromotionDocumentPayload | null;
      overviewLabels?: Record<string, string>;
    }
  | {
      mode: 'edit';
      settings: JsonObject;
      document?: PromotionDocumentPayload | null;
      overviewLabels?: Record<string, string>;
      blank?: boolean;
    };

export type InitializedEditorSession = {
  screens: DocumentScreenState[];
  baselineScreens: DocumentScreenState[];
  blank: boolean;
};

/** Глубокое клонирование JSON-значения без внешних зависимостей. */
function cloneJson<T extends JsonValue>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => cloneJson(item)) as T;
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = cloneJson(v);
  }
  return out as T;
}

/** Глубокое клонирование массива экранов документа. */
export function cloneScreens(screens: readonly DocumentScreenState[]): DocumentScreenState[] {
  return screens.map((screen) => ({
    screenId: screen.screenId,
    title: screen.title,
    content: screen.content ? cloneJson(screen.content) : null,
    ...(screen.isPredefined ? { isPredefined: true } : {}),
  }));
}

/** Сравнивает два состояния экранов (состав, порядок, заголовки, содержимое). */
export function areScreensEqual(
  a: readonly DocumentScreenState[],
  b: readonly DocumentScreenState[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i];
    const right = b[i];
    if (left.screenId !== right.screenId || left.title !== right.title) {
      return false;
    }
    if (JSON.stringify(left.content) !== JSON.stringify(right.content)) {
      return false;
    }
  }
  return true;
}

function makeUniqueTitle(
  desired: string,
  existingScreens: readonly Pick<DocumentScreenState, 'screenId' | 'title'>[],
  fallbackPrefix = 'Экран',
): string {
  const candidate = desired.trim().slice(0, 50);
  if (candidate && validateScreenTitle(candidate, existingScreens).ok) {
    return candidate;
  }
  let index = 1;
  while (true) {
    const nextTitle = `${fallbackPrefix} ${index}`;
    if (validateScreenTitle(nextTitle, existingScreens).ok) {
      return nextTitle;
    }
    index += 1;
  }
}

function nextAnonymousTitle(
  existingScreens: readonly Pick<DocumentScreenState, 'screenId' | 'title'>[],
  startIndex = 1,
): string {
  let index = startIndex;
  while (true) {
    const candidate = `Экран ${index}`;
    if (validateScreenTitle(candidate, existingScreens).ok) {
      return candidate;
    }
    index += 1;
  }
}


/**
 * Детерминированная инициализация `screens[]` и `baselineScreens[]` для всех 4 режимов входа в редактор:
 * - `new-blank`: экраны из `blankDoc()` с заголовками из `BLANK_META`;
 * - `new-doc`: ровно 2 пустых экрана («Настройки», «Базовый экран»);
 * - `template`: клон `document.screens`, либо разбиение верхнеуровневых ключей `settings` на экраны;
 * - `edit`: восстановление `document.screens`, либо fallback-нарезка legacy-записи через `screenList`.
 */
export function initializeEditorSession(input: InitializeEditorSessionInput): InitializedEditorSession {
  if (input.mode === 'new-blank') {
    const blank = blankDoc();
    const screens: DocumentScreenState[] = [];
    const usedIds: string[] = [];
    for (const [key, value] of Object.entries(blank)) {
      const screenId = generateScreenId(usedIds, key);
      usedIds.push(screenId);
      const title = makeUniqueTitle(BLANK_META[key] ?? key, screens);
      screens.push({
        screenId,
        title,
        content: { [key]: cloneJson(value) },
      });
    }
    return {
      screens,
      baselineScreens: cloneScreens(screens),
      blank: true,
    };
  }

  if (input.mode === 'new-doc') {
    const screens: DocumentScreenState[] = [
      { screenId: 'scr_settings', title: 'Настройки', content: null, isPredefined: true },
      { screenId: 'scr_base', title: 'Базовый экран', content: null, isPredefined: true },
    ];
    return {
      screens,
      baselineScreens: cloneScreens(screens),
      blank: false,
    };
  }

  if (input.mode === 'template') {
    if (input.document) {
      const screens = fromStoredDocument(input.document);
      return {
        screens,
        baselineScreens: cloneScreens(screens),
        blank: false,
      };
    }

    const screens: DocumentScreenState[] = [];
    const usedIds: string[] = [];
    let anonCounter = 1;
    for (const [key, value] of Object.entries(input.settings)) {
      const screenId = generateScreenId(usedIds, key);
      usedIds.push(screenId);
      const knownLabel = input.overviewLabels?.[key] ?? FIELD_META[key]?.label;
      const title = knownLabel
        ? makeUniqueTitle(knownLabel, screens)
        : nextAnonymousTitle(screens, anonCounter++);
      screens.push({
        screenId,
        title,
        content: { [key]: cloneJson(value) },
      });
    }
    return {
      screens,
      baselineScreens: cloneScreens(screens),
      blank: false,
    };
  }

  // mode === 'edit'
  const isBlank = input.blank ?? false;
  if (input.document) {
    const screens = fromStoredDocument(input.document);
    return {
      screens,
      baselineScreens: cloneScreens(screens),
      blank: isBlank,
    };
  }

  // Legacy-запись с `document: null`: fallback-генерация через `screenList`
  const defs = screenList(input.settings, input.overviewLabels ?? {}, isBlank);
  const screens: DocumentScreenState[] = [];
  const usedIds: string[] = [];
  for (const def of defs) {
    const screenId = generateScreenId(usedIds, def.id);
    usedIds.push(screenId);
    const content: JsonObject = {};
    for (const key of def.keys) {
      if (key in input.settings) {
        content[key] = cloneJson(input.settings[key]);
      }
    }
    const title = makeUniqueTitle(def.label, screens);
    screens.push({
      screenId,
      title,
      content: Object.keys(content).length > 0 ? content : null,
    });
  }

  return {
    screens,
    baselineScreens: cloneScreens(screens),
    blank: isBlank,
  };
}

function fromStoredDocument(doc: PromotionDocumentPayload): DocumentScreenState[] {
  const usedIds: string[] = [];
  const out: DocumentScreenState[] = [];
  for (const rawScreen of doc.screens) {
    const screenId = generateScreenId(usedIds, rawScreen.screenId || 'screen');
    usedIds.push(screenId);
    const title = makeUniqueTitle(rawScreen.title, out);
    out.push({
      screenId,
      title,
      content: rawScreen.content ? cloneJson(rawScreen.content) : null,
    });
  }
  return out;
}
