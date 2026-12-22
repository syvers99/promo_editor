'use client';

import { AlertCircle, Check, Loader2 } from 'lucide-react';
import type { DocChipModel } from '@/lib/promoEditor/objectCard';

/** тон пилюли → класс цвета (те же оттенки, что у пилюли вида, §2.4) */
const TONE_CLASS: Record<string, string> = {
  clean: 'pe-view-chip-clean',
  dirty: '',
  saving: '',
  error: 'pe-view-chip-error',
};

/**
 * Пилюля состояния документа в шапке (§2.1, §2.4): вторая из двух, рядом с «Сохранить» — статус
 * относится к действию, к которому относится. Отдельно от пилюли вида: правки документа записываются
 * только по кнопке и одним запросом на всю промоакцию, правки вида — автоматически и по каждому
 * источнику (§5.1), поэтому «сохранено» у них значит разное.
 *
 * Причина отказа в текст не входит (правило длины §2.4): в пилюле — первое предложение не длиннее
 * 40 символов, целиком она в плашке над формой (§2.3) и в поп-овере «Сеанс» (§2.5). На 1024–1279 px
 * текст сворачивается в точку со счётчиком (§2.6).
 */
export default function DocStatusChip({
  model,
  onShowChanges,
}: {
  model: DocChipModel;
  onShowChanges?: () => void;
}) {
  const icon =
    model.kind === 'saving' ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> :
    model.kind === 'error' ? <AlertCircle className="h-3.5 w-3.5 shrink-0" /> :
    model.kind === 'clean' ? <Check className="h-3.5 w-3.5 shrink-0" /> :
    null;
  const cls = `pe-view-chip pe-status-pill ${TONE_CLASS[model.kind] ?? ''} ${model.kind === 'dirty' ? 'pe-status-pill-dirty' : ''}`;
  const clickable = !!onShowChanges && model.count > 0;

  const content = (
    <>
      {icon}
      <span className={model.count > 0 ? 'hidden xl:inline pe-status-text' : 'pe-status-text'}>{model.text}</span>
      {model.count > 0 ? (
        <span className="pe-status-dot" aria-hidden="true">
          ● {model.count}
        </span>
      ) : null}
    </>
  );

  if (clickable) {
    return (
      <button
        type="button"
        className={cls}
        onClick={onShowChanges}
        title={`${model.full} — показать изменения`}
        aria-label={`Состояние документа: ${model.full}. Показать изменения`}
      >
        {content}
      </button>
    );
  }

  return (
    <span className={cls} role="status" title={model.full} aria-label={`Состояние документа: ${model.full}`}>
      {content}
    </span>
  );
}
