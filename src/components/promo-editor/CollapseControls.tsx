'use client';

import { useDispatch } from './fields/contexts';

type Props = {
  /** открыт ли хотя бы один блок на экране — определяет подпись и направление переключения */
  anyOpen: boolean;
  /** аккордеоны разделов «сборного» экрана живут в состоянии страницы — кнопка подключает их снаружи */
  onSections?: (closed: boolean) => void;
};

/** «Свернуть всё / Развернуть всё» — одна кнопка-переключатель по прототипу (`promo-progress-redesign-sidebar-preview.html`). */
export default function CollapseControls({ anyOpen, onSections }: Props) {
  const dispatch = useDispatch();
  const toggleAll = () => {
    const closed = anyOpen;
    dispatch({ t: 'collapseAll', closed });
    onSections?.(closed);
  };
  return (
    <button
      type="button"
      className="pe-hero-btn pe-hero-btn-ghost"
      title={anyOpen ? 'Свернуть все группы и элементы массивов' : 'Развернуть все группы и элементы массивов'}
      onClick={toggleAll}
    >
      {anyOpen ? 'Свернуть всё' : 'Развернуть всё'}
    </button>
  );
}
