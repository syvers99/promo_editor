'use client';

import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Database,
  Loader2,
  XCircle,
} from 'lucide-react';
import type { Promotion } from '@/types';
import type { RootKeyConflict } from '@/lib/promoEditor/types';
import { PARAM_META, labelOf } from '@/lib/promoEditor/fieldMeta';
import JsonView from './JsonView';
import ScreenHero from './ScreenHero';

export type SaveResult =
  | { kind: 'success'; promotion: Promotion }
  | { kind: 'error'; message: string }
  | null;

type Props = {
  mode: 'create' | 'edit';
  id: number | null;
  payloadText: string;
  /** длина строки settings — главный контроль против «объекта вместо строки» */
  settingsLength: number;
  /** ошибки клиентской валидации promotionCreateSchema */
  fieldErrors: Record<string, string>;
  generalError: string;
  conflicts?: RootKeyConflict[];
  saving: boolean;
  result: SaveResult;
  onSave: () => void;
  onGotoParams: () => void;
  /** перейти к конкретной колонке «Параметров промоакции» (фокус + подсветка) */
  onGotoParam: (key: string) => void;
  onGotoOverview?: () => void;
};

/** RU-подпись колонки из ошибок: словарь PARAM_META, иначе словарь FIELD_META, иначе ключ как есть. */
function columnLabel(key: string): string {
  const root = key.split('.')[0];
  if (root === 'document' || root === 'screens') return 'Структура документа';
  const meta = PARAM_META[root as keyof typeof PARAM_META];
  return meta?.label ?? labelOf(root);
}

/**
 * Экран сохранения — вторичный: чек-лист (метод, id, длина settings, статус валидации),
 * переход к ошибке по клику и предпросмотр тела запроса. Само сохранение доступно
 * и из шапки — этот экран повторяет действие и показывает, что именно уйдёт на сервер.
 */
export default function SaveScreen({
  mode,
  id,
  payloadText,
  settingsLength,
  fieldErrors,
  generalError,
  conflicts = [],
  saving,
  result,
  onSave,
  onGotoParams,
  onGotoParam,
  onGotoOverview,
}: Props) {
  const errorEntries = Object.entries(fieldErrors);
  const hasConflicts = conflicts.length > 0;
  const hasClientErrors = errorEntries.length > 0 || !!generalError || hasConflicts;
  const method = mode === 'create' ? 'POST' : 'PATCH';
  const endpoint = mode === 'create' ? '/api/promotions' : `/api/promotions/${id}`;

  return (
    <div>
      <ScreenHero
        icon={Database}
        title={mode === 'create' ? 'Сохранение в базу' : `Обновление промоакции id=${id}`}
        description="Документ из редактора сохраняется только в нашу базу: POST /api/promotions (создание) или PATCH /api/promotions/<id> (правка). Никаких внешних endpoint — только таблица promotions."
      />

      {result?.kind === 'success' ? (
        <div className="pe-banner pe-banner-ok" role="status">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <div>
            <p className="font-medium">
              {mode === 'edit' ? 'Изменения сохранены' : `Промоакция сохранена · id=${result.promotion.id}`}
            </p>
            <p className="pe-meta mt-1">
              {result.promotion.name} · class={result.promotion.class} · version={result.promotion.version} ·
              settings {settingsLength.toLocaleString('ru-RU')} симв.
            </p>
          </div>
        </div>
      ) : (
        <>
          {result?.kind === 'error' && (
            <div className="pe-banner pe-banner-err mb-4" role="alert">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <div>
                <p className="font-medium">{result.message}</p>
                <button type="button" className="pe-mini-btn mt-2" onClick={onGotoParams}>
                  Перейти к параметрам
                </button>
              </div>
            </div>
          )}

          <div className="pe-summary">
            <p className="pe-params-title !mb-2">Перед отправкой</p>
            <div className="pe-summary-row">
              <Check className="h-4 w-4 shrink-0 text-[var(--pe-success)]" />
              <span className="font-mono text-xs">
                {method} {endpoint}
              </span>
              <span className="pe-meta">{mode === 'create' ? 'новая запись' : `обновление id=${id}`}</span>
            </div>
            <div className="pe-summary-row">
              <Check className="h-4 w-4 shrink-0 text-[var(--pe-success)]" />
              <span>
                settings — JSON-строка, {settingsLength.toLocaleString('ru-RU')} симв. (не объект — сервер ждёт строку)
              </span>
            </div>
            <div className="pe-summary-row">
              {hasClientErrors ? (
                <XCircle className="h-4 w-4 shrink-0 text-[var(--pe-error)]" />
              ) : (
                <Check className="h-4 w-4 shrink-0 text-[var(--pe-success)]" />
              )}
              <span>
                {hasClientErrors
                  ? `Валидация: ошибок ${errorEntries.length + conflicts.length || 1} — исправьте, сохранение из шапки не пропустит запрос`
                  : 'Валидация: ошибок нет'}
              </span>
            </div>
            {generalError && <p className="pe-issue">{generalError}</p>}
            {conflicts.map((conflict) => (
              <button
                key={`conflict:${conflict.key}`}
                type="button"
                className="pe-summary-err"
                onClick={() => onGotoOverview?.()}
              >
                <span>
                  <b>Конфликт корневого ключа</b>
                  <span className="pe-f-key ml-2">{conflict.key}</span> — дублируется на экранах:{' '}
                  {conflict.screens.map((s) => s.title).join(', ')}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-xs">
                  исправить <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </button>
            ))}
            {errorEntries.map(([key, message]) => {
              const isDocError = key === 'document' || key === 'screens' || key.startsWith('screens.');
              return (
                <button
                  key={key}
                  type="button"
                  className="pe-summary-err"
                  onClick={() => (isDocError && onGotoOverview ? onGotoOverview() : onGotoParam(key))}
                >
                  <span>
                    <b>{columnLabel(key)}</b>
                    <span className="pe-f-key ml-2">{key}</span> — {message}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs">
                    исправить <ArrowUpRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              );
            })}
          </div>

          <div className="pe-payload">
            <div className="pe-payload-head">
              <span className="font-medium">Тело запроса</span>
              <span className="pe-badge pe-badge-str">
                settings — JSON-строка, {settingsLength.toLocaleString('ru-RU')} симв.
              </span>
            </div>
            <JsonView text={payloadText} />
          </div>

          <div className="mt-6 flex justify-center">
            <button type="button" className="btn-pill" disabled={saving} onClick={onSave}>
              {saving ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Сохраняем...
                </>
              ) : (
                <>
                  <Database className="h-5 w-5" />
                  {mode === 'create' ? 'Сохранить в базу' : 'Сохранить изменения'}
                </>
              )}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
