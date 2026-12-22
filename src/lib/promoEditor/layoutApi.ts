import {
  promotionLayoutsGetSchema,
  type InitialLayout,
  type PromotionLayouts,
  type PromotionLayoutsPatch,
} from './layoutSchema';

/**
 * Тонкие обёртки над API вида для клиента: без состояний и ретраев, только разбор кодов.
 * 404 — штатный «вида ещё нет», не ошибка.
 */

/**
 * Отказ сохранения вида: причину (`reason`) и карту проблемных записей (`fields`) переносим до UI.
 * Прежде обёртки возвращали пустой `{kind:'error'}`/строку `'error'`, из-за чего индикатор врал
 * про «сервер недоступен» даже при отказе валидации, а оператор не знал, какую запись править (R-2, FR-10).
 */
export type SaveFailure = { kind: 'error'; status?: number; reason?: string; fields?: Record<string, string> };

export type SaveOutcome =
  | { kind: 'saved'; rev: number }
  /** серверный rev не совпал с клиентским: в `rev`/`payload` — актуальное состояние сервера (`payload: null` — строку удалили) */
  | { kind: 'conflict'; rev: number; payload: unknown }
  | SaveFailure;

/** Исход PUT per-promo вида: своего `rev` нет (Д-12), зато бывает «промоакцию успели удалить» (404). */
export type SavePromotionOutcome = { kind: 'saved' } | { kind: 'missing' } | SaveFailure;

const OFFLINE = 'Нет соединения с сервером';

/** Тело отказа `{error, fields}` → `SaveFailure`: сервер описывает причину валидации по записям (§8.1). */
async function toFailure(res: Response): Promise<SaveFailure> {
  const data = (await res.json().catch(() => null)) as { error?: unknown; fields?: unknown } | null;
  const reason = typeof data?.error === 'string' ? data.error : undefined;
  const fields =
    data?.fields && typeof data.fields === 'object' && !Array.isArray(data.fields)
      ? (Object.fromEntries(
          Object.entries(data.fields as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
        ) as Record<string, string>)
      : undefined;
  return { kind: 'error', status: res.status, reason, fields };
}

export async function fetchLayout(scope: string): Promise<InitialLayout | null> {
  try {
    const res = await fetch(`/api/ui-layout/${encodeURIComponent(scope)}`);
    if (res.status === 404) return null;
    if (!res.ok) return null;
    const data = (await res.json()) as InitialLayout;
    return data && typeof data.rev === 'number' && data.payload ? data : null;
  } catch {
    return null;
  }
}

/** `payload` — payload конкретного scope'а (экран — `LayoutPayload`, «Обзор» — `OverviewLayoutPayload`). */
export async function saveLayout(scope: string, payload: unknown, rev: number): Promise<SaveOutcome> {
  try {
    const res = await fetch(`/api/ui-layout/${encodeURIComponent(scope)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload, rev }),
    });
    if (res.ok) {
      const data = (await res.json()) as { rev?: number };
      // 200 без `rev` — контракт сломан: молча считать правку сохранённой нельзя (§7 «error»)
      return typeof data.rev === 'number' ? { kind: 'saved', rev: data.rev } : { kind: 'error', status: res.status, reason: 'Сервер вернул нечитаемый ответ' };
    }
    if (res.status === 409) {
      const data = (await res.json().catch(() => null)) as { rev?: number; payload?: unknown } | null;
      return { kind: 'conflict', rev: data?.rev ?? 0, payload: data?.payload ?? null };
    }
    return await toFailure(res);
  } catch {
    return { kind: 'error', reason: OFFLINE };
  }
}

/**
 * Собственные настройки вида промоакции: `null` — промоакции нет (404), `{}` — своих строк нет.
 * Сбой сети/сервера — throw: вызывающий показывает баннер «показан глобальный» (ТЗ §11).
 */
export async function fetchPromotionLayouts(id: number): Promise<PromotionLayouts | null> {
  const res = await fetch(`/api/promotions/${id}/layout`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Не удалось получить вид промоакции');
  const parsed = promotionLayoutsGetSchema.safeParse(await res.json());
  if (!parsed.success) {
    console.error('Нераспознанный ответ вида промоакции — считаем, что своих настроек нет', parsed.error);
    return {};
  }
  return parsed.data.layouts;
}

/**
 * PUT per-promo вида кнопкой «Сохранить в базу» (Д-2): без rev (Д-6), поэтому из исходов
 * только успех, «промоакцию успели удалить» (404) и отказ — с причиной и картой записей, чтобы
 * чип называл причину, а не «сервер недоступен» на любую беду (FR-10).
 */
export async function savePromotionLayouts(id: number, layouts: PromotionLayoutsPatch): Promise<SavePromotionOutcome> {
  try {
    const res = await fetch(`/api/promotions/${id}/layout`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ layouts }),
    });
    if (res.ok) return { kind: 'saved' };
    if (res.status === 404) return { kind: 'missing' };
    return await toFailure(res);
  } catch {
    return { kind: 'error', reason: OFFLINE };
  }
}
