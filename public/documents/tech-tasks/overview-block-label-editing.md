# ТЗ: Inline-переименование блоков на странице «Обзор документа» (OverviewScreen)

## 1. Проблема

На странице **«Обзор документа»** отображаются блоки документа (аккордеоны):
- «Название акции» (ключи: `name`, `limits`, `startedVersion`, `siWebEnabled`)
- «Ограничения участия» (ключ: `limits`)
- «Тексты пушей» (ключ: `pushNotifications`)
- и т.д.

Каждый блок имеет:
- **JSON-ключ** — идентификатор в settings (`name`, `limits`, `pushNotifications`)
- **Display-название** — жирный заголовок над блоком (из `FIELD_META` или пользовательский)

**Текущее поведение:** карандаш рядом с заголовком блока открывает `EditItemModal` — модалку с полным редактированием элемента (ключ, тип, значение). Пользователь не может просто переименовать блок, как на страницах «Параметры» и «Название акции».

**Требуется:** inline-редактор названия блока на OverviewScreen — тот же паттерн, что на NameScreen/ParamsScreen (карандаш → input + ✓/✗ → Enter сохраняет, Esc отменяет).

## 2. Архитектура названий

Система поддерживает 3 уровня названий:

```
JSON-ключ (идентификатор)     → name, limits, pushNotifications  (нельзя менять)
Block label (заголовок блока)  → EditorState.labels["name"]       → можно менять
Field label (подпись поля)     → paramsOrder.labels["type"]       → можно менять (useLabelEdit)
```

**Block label** хранится в `EditorState.labels` (Record<string, string>). Изменяется диспатчем `{ t: 'setLabel', key, label }`. Сохраняется в `promotion_layouts` при сохранении промоакции или при авто-сейве.

## 3. Решение

### 3.1. Добавить inline-редактор block label на OverviewScreen

В компоненте `OverviewItem` добавить состояние `renaming` и inline-редактор названия:

```tsx
// В OverviewItem:
const [editingTitle, setEditingTitle] = useState<string | null>(null);
const [draftTitle, setDraftTitle] = useState('');

// Начало редактирования
const startRename = (key: string, currentLabel: string) => {
  setEditingTitle(key);
  setDraftTitle(currentLabel);
};

// Сохранение
const commitRename = () => {
  if (editingTitle && draftTitle.trim()) {
    dispatch({ t: 'setLabel', key: editingTitle, label: draftTitle.trim() });
  }
  setEditingTitle(null);
};

// Отмена
const cancelRename = () => {
  setEditingTitle(null);
};
```

### 3.2. UI inline-редактора (шаблон из NameScreen)

```tsx
{editingTitle === sc.keys[0] ? (
  <span className="pe-f-edit flex-1">
    <input
      className="pe-f-rename"
      value={draftTitle}
      maxLength={SECTION_TITLE_MAX}
      spellCheck={false}
      aria-label={`Название раздела ${sc.label}`}
      title="Enter — сохранить, Esc — отменить"
      onChange={(e) => setDraftTitle(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commitRename();
        if (e.key === 'Escape') cancelRename();
      }}
      onBlur={commitRename}
      autoFocus
      ref={(el) => el?.focus()}
    />
    <span className="pe-params-edit-btns">
      <button type="button" onClick={commitRename} title="Сохранить">✓</button>
      <button type="button" onClick={cancelRename} title="Отменить">✗</button>
    </span>
  </span>
) : (
  <span className="pe-ov-label-text">
    {sc.label}
  </span>
)}
```

### 3.3. Индикатор «своё название»

Если `labels[sc.keys[0]]` отличается от `labelOf(sc.keys[0], blank)` — карандаш должен быть жёлтым (`pe-f-renamed`).

### 3.4. Переиспользование useLabelEdit()

Хук `useLabelEdit(order)` из `fields/useLabelEdit.tsx` предназначен для `ParamsLayoutApi`. Для OverviewScreen нужно:
- Либо расширить хук поддержкой dispatch (переименование через `dispatch({ t: 'setLabel' })`)
- Либо создать аналогичный хук `useOverviewRename()` который работает с dispatch-механизмом

**Рекомендация:** Создать `useOverviewRename()` как обёртку поверх паттерна — тот же renaming/draft/editText/editButtons, но коммитит через `dispatch({ t: 'setLabel' })`.

### 3.5. Интеграция

| Компонент | Что |
|---|---|
| `OverviewScreen.tsx` | Добавить state `editingTitle`, `draftTitle`, функции start/commit/cancel; передать в OverviewItem |
| `OverviewItem.tsx` | Показать input вместо текста названия при `editingTitle === sc.keys[0]`; кнопка ✓/✗ |
| `useLabelEdit.tsx` | Не трогать — OverviewScreen использует dispatch, а not order-based API |

## 4. Изменения в файлах

### 4.1. `src/components/promo-editor/OverviewScreen.tsx`

Добавить state и передать props в OverviewItem:

```tsx
type Props = {
  // ... существующие props
  /** inline-редактирование названия блока */
  editingTitle: string | null;
  onRenameStart: (key: string, currentLabel: string) => void;
  onRenameCommit: () => void;
  onRenameCancel: () => void;
};
```

### 4.2. `src/components/promo-editor/OverviewItem.tsx`

Заменить отображение `sc.label` на conditional:

```tsx
// Шапка блока — вместо простого span:
<div className="pe-ov-head">
  <button
    aria-expanded={open}
    onClick={onToggle}
    className="group flex min-w-0 flex-1 items-center gap-3 text-left"
  >
    {editing ? (
      // inline-редактор
      <span className="pe-f-edit">
        <input className="pe-f-rename" ... />
        <span className="pe-params-edit-btns">
          <button onClick={onRenameCommit}>✓</button>
          <button onClick={onRenameCancel}>✗</button>
        </span>
      </span>
    ) : (
      // обычное название
      <span
        className="min-w-0 flex-1 text-lg font-semibold ..."
        title={custom ? `Исходное название: «${labelOf(sc.keys[0], blank)}»` : undefined}
      >
        {sc.label}
      </span>
    )}
    ...
  </button>
  {не редактируем && (
    <button className={cx('pe-ov-edit', custom && 'pe-ov-renamed')}
      onClick={() => onRenameStart(sc.keys[0], sc.label)}>
      <Pencil />
    </button>
  )}
</div>
```

## 5. Поведение

1. Клик по карандашу → заголовок блока заменяется на input с текущим названием
2. Input фокусируется и текст выделяется
3. Enter или клик ✓ → сохраняется `dispatch({ t: 'setLabel', key, label })` → input заменяется обратно на текст
4. Esc или клик ✗ → отмена, показывается старый текст
5. Blur → автосохранение
6. Максимум символов: `FIELD_LABEL_MAX` (60)
7. Своё название визуально отличить: карандаш жёлтый (`pe-f-renamed`), tooltip показывает исходное

## 6. Не изменять

- `EditItemModal` — не трогать, он нужен для полной правки элементов
- `ParamsLayoutApi` — этот уровень названий (поля карточек) уже реализован
- `useLabelEdit.tsx` — использовать шаблон, не расширять

## 7. Критерии готовности

- [ ] На OverviewScreen у каждого блока есть карандаш рядом с жирным названием
- [ ] Клик по карандашу → inline input вместо названия
- [ ] Enter / ✓ сохраняет, Esc / ✗ отменяет, blur автосохраняет
- [ ] Своё название отображается стилизованно (жёлтый карандаш)
- [ ] Изменения сохраняются в `EditorState.labels`
- [ ] После перезагрузки страницы своё название сохраняется
- [ ] lint && tsc проходят без ошибок
