export type JsonScalar = string | number | boolean | null;
export type JsonValue = JsonScalar | JsonValue[] | { [k: string]: JsonValue };
export type JsonObject = { [k: string]: JsonValue };
/** Путь внутри JSON-документа: ключи объектов и индексы массивов. */
export type JsonPath = (string | number)[];

/**
 * Редактируемые колонки таблицы `promotions`.
 * Даты и числа храним строками ('' = не задано): так проще гарантировать,
 * что в payload не попадут null/NaN/'' там, где схема их не принимает.
 */
export type PromoParams = {
  type: string;
  name: string;
  description: string;
  channel: string;
  class: string;
  active: boolean;
  auto_consent: boolean;
  priority: string;
  duration: string;
  campaign: string;
  technical_description: string;
  extended_description: string;
  start_datetime: string;
  end_datetime: string;
  join_start_datetime: string;
  join_end_datetime: string;
  version: string;
};

export type ScreenDef = {
  id: string;
  label: string;
  keys: string[];
  group: boolean;
};

/** Состояние отдельного экрана в документе промоакции. */
export type DocumentScreenState = {
  screenId: string;
  title: string;
  content: JsonObject | null;
  isPredefined?: boolean;
};

/** Версионированная структура документа промоакции для хранения в БД и передачи по API. */
export type PromotionDocumentPayload = {
  v: 1;
  screens: Array<{
    screenId: string;
    title: string;
    content: JsonObject | null;
  }>;
};

/** Конфликт корневого ключа между несколькими экранами документа. */
export type RootKeyConflict = {
  key: string;
  screens: Array<{
    screenId: string;
    title: string;
  }>;
};
