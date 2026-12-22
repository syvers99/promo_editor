# Техническое задание: Редактирование названий и описаний параметров в режиме конструктора

## 1. Контекст

На странице **«Параметры»** и на экране **«Название акции» (NameScreen)** уже реализован полный механизм редактирования:
- Переименование разделов (карандаш рядом с заголовком группы)
- Переименование полей (карандаш в шапке карточки поля)
- Добавление/редактирование пояснений (карандаш под полем)

**NameScreen** реализует это через методы `fieldHead()` (~строки 85-130) и `hintNode()` (~строки 132-177), которые сохраняют через `order.renameField()` и `order.renameHint()`.

Режим **«Конструктор»** (экраны `DocScreen`) для параметров промоакции (`type`, `name`, `description`, `extended_description`) этот UX не имеет — показывает их только как ключи JSON через `Entry → ScalarField`.

**Цель:** Добавить возможность редактирования названия и краткого описания каждого параметра прямо в режиме конструктора, используя тот же механизм, что в NameScreen.

---

## 2. Выявленные проблемы и решение

### Проблема 1: Несовместимость типов order

| Компонент | Тип order | Ключи | Где хранится |
|---|---|---|---|
| ParamsScreen | `useParamsLayout(PROMO_GROUPS, paramTexts)` → `ParamsLayoutApi<PromoParams>` | type, name, description, channel... (16 полей колонок promotions) | scope `params`, localStorage `vibe:promo-editor-layout:promo-editor:params` |
| NameScreen | `useParamsLayout(nameGroups, nameTexts)` → `ParamsLayoutApi<string>` | name, limits, startedVersion, siWebEnabled, pushNotifications... (document keys) | scope `name`, localStorage `vibe:promo-editor-layout:promo-editor:name` |
| DocScreen (конструктор) | **НЕТ** | Все document keys: type, name, description, limits, pushNotifications... | — |

Просто пробросить `paramsOrder` на DocScreen **нельзя**: он знает только PromoParams keys, а DocScreen рендерит document keys.

### Проблема 2: NameScreen получает order как prop

NameScreen уже получает `order: ParamsLayoutApi<string>` как prop. Он не работает через контекст. Пробрасывать NameScreen через контекст бессмысленно.

### Решение: универсальный wrapper `useDocLabels()`

Создать в PromoEditor wrapper `useDocLabels(doc: JsonObject)`:
- Объединяет labels/hints из `paramsOrder` и `nameOrder`
- Для известных ключей использует `FIELD_META[key]?.label/hint` из docModel
- Для user-created keys — fallback на сам ключ
- Пробрасывается через новый `OrderContext<string>` на DocScreen

---

## 3. Пошаговый план

### Шаг 1: Создать `useLabelEdit()` — вынести из NameScreen
**Файл:** `src/components/promo-editor/fields/useLabelEdit.ts`

**Что вынести (~80 строк из NameScreen):**
- State: `renaming`, `draft`, `inputRef`, `pencilRef`
- Функции: `startRename()`, `commitRename()`, `cancelRename()`, `renameKeys()`
- UI-хелперы: `editText()`, `editButtons()`, `keepFocus`
- Возврат объекта `{ renaming, draft, inputRef, pencilRef, startRename, commitRename, cancelRename, editText, editButtons }`

**Параметр:** `order: ParamsLayoutApi<string>` — универсальный, для любых document keys.

**Не трогать:** `LabelEditor.tsx` — переиспользовать, не менять.

---

### Шаг 2: Рефакторинг NameScreen
**Файл:** `src/components/promo-editor/NameScreen.tsx`

Заменить методы `fieldHead()` и `hintNode()` на использование нового `useLabelEdit(order)`. Логика идентична, код сокращается на ~80 строк.

---

### Шаг 3: Добавить `OrderContext<string>`
**Файл:** `src/components/promo-editor/fields/contexts.ts`

Добавить:
```typescript
export const OrderContext = createContext<ParamsLayoutApi<string> | null>(null);
export function useOrder(): ParamsLayoutApi<string> | null {
  return useContext(OrderContext);
}
```

**Не менять:** существующие контексты (DispatchContext, ChangedContext, FieldLabelsContext и т.д.).

---

### Шаг 4: Создать `useDocLabels()` wrapper + обернуть DocScreen
**Файл:** `src/components/promo-editor/PromoEditor.tsx`

Создать хук-обёртку (внутри PromoEditor или в отдельном файле):

```typescript
// useDocLabels() — универсальный order для document keys
function useDocLabels(doc: JsonObject): ParamsLayoutApi<string> {
  const labelsMap = useMemo(() => {
    // Объединяем labels из paramsOrder и nameOrder
    const all: Record<string, string> = {};
    // Из paramsOrder — PromoParams keys
    for (const [key, val] of Object.entries(paramsOrder.labels)) all[key] = val;
    for (const [key, val] of Object.entries(paramsOrder.hints)) all[`__hint:${key}`] = val;
    // Из nameOrder — document keys
    for (const [key, val] of Object.entries(nameOrder.labels)) all[key] = val;
    for (const [key, val] of Object.entries(nameOrder.hints)) all[`__hint:${key}`] = val;
    return all;
  }, [paramsOrder.labels, paramsOrder.hints, nameOrder.labels, nameOrder.hints]);

  const getLabel = useCallback((k: string) => {
    return labelsMap[k] ?? labelOf(k, state.blank) ?? k;
  }, [labelsMap, state.blank]);

  const getHint = useCallback((k: string) => {
    return labelsMap[`__hint:${k}`] ?? hintOf(k) ?? '';
  }, [labelsMap]);

  // Методы, совместимые с ParamsLayoutApi<string>:
  return useMemo(() => ({
    labelFor: getLabel,
    hintFor: getHint,
    // renameField/renameHint — пишут в unified store, debounced save
    // sectionGripProps, fieldGripProps — для drag on this screen
    // layout, baseTitle, sectionClass, fieldClass — derived from merged state
  }), [getLabel, getHint, /* ... */]);
}
```

Затем обёрнуть DocScreen в Provider:
```tsx
<OrderContext.Provider value={docLabels}>
  <DocScreen ... />
</OrderContext.Provider>
```

**Важно:** это не paramsOrder — это **новый** объект, который умеет работать с document keys. Сохранение — через `savePromotionLayouts()` (тот же API что у nameOrder).

---

### Шаг 5: Подключить OrderContext на ScalarField
**Файл:** `src/components/promo-editor/fields/ScalarField.tsx`

Подключить контекст:
```tsx
import { useOrder } from './contexts';
const order = useOrder();
```

Если `order` есть — показать карандаш рядом с названием (через `fieldHead`-подобный паттерн из useLabelEdit) и карандаш под полем для hint (по аналогии с `hintNode` из NameScreen).

Для `type`, `name`, `description`, `extended_description` — использовать `order.labelFor(k)` и `order.hintFor(k)` как имена.

---

### Шаг 5б: Fallback для неизвестных document keys
Document keys типа `pushNotifications`, `limits`, `checkReward` **не имеют** метаданных в `PARAM_META`.

Источники fallback:
1. `FIELD_META[key]?.label` — из `fieldMeta.ts`
2. `BLANK_META[key]` — если blank mode
3. Сам ключ `key`

---

### Шаг 6: DocScreen — проверить проброс контекста
DocScreen не меняет layout — он рендерит document tree. Context должен "пройти насквозь": PromoEditor → DocScreen → Entry → ScalarField. Не менять сам DocScreen если context работает через provider.

---

### Шаг 7: Ручное тестирование
1. Открыть конструктор «с нуля» (`?new=blank`) или загрузить документ
2. Раскрыть раздел с полями `type`, `name`, `description`, `extended_description`
3. Кликнуть карандаш рядом с названием `description` → ввести своё → Enter
4. Кликнуть карандаш под полем → ввести пояснение → Enter
5. Переключиться на ParamsScreen → убедиться что изменения видны
6. Сохранить промоакцию → закрыть → открыть снова → проверить persistence

---

### Шаг 8: Обновить документацию
`public/documents/editor-layout.md` — добавить раздел про `useDocLabels()` wrapper и OrderContext.

---

### Шаг 9: lint && tsc --noEmit
Проверить что всё зелёное.

---

## 4. Архитектура данных

### Что хранится где

```
EditorState.labels     → overview block names (OverviewScreen)
paramsOrder.labels     → PromoParams field names (ParamsScreen)  
paramsOrder.hints      → PromoParams field hints (ParamsScreen)
nameOrder.labels       → document key names (NameScreen)
nameOrder.hints        → document key hints (NameScreen)
editorState.meta[*]    → NodeMeta per path (builder mode: required, desc, format...)
```

### useDocLabels() объединяет:
- `paramsOrder.labels` + `paramsOrder.hints` (PromoParams keys)
- `nameOrder.labels` + `nameOrder.hints` (document keys)
- `FIELD_META[key]` fallback для неизвестных
- Сохранение → `savePromotionLayouts()` (универсальный метод)

---

## 5. Неизменяемые компоненты

**Не трогать:**
- `ParamsScreen.tsx` — логика уже реализована
- `LabelEditor.tsx` — переиспользовать, не менять
- `dragContext.ts`, существующие контексты — не менять базовые
- `JsonView.tsx`, `JsonPanel.tsx` — не трогать
- `OverviewScreen.tsx` — не менять список секций
- `ScalarField.tsx` — ТОЛЬКО добавить подключение OrderContext (Шаг 5), не менять контролы

---

## 6. Критерии готовности

- [ ] На каждом скалярном поле конструктора есть карандаш рядом с названием
- [ ] На каждом поле с описанием есть карандаш для добавления пояснения
- [ ] Enter сохраняет, Esc отменяет, blur автосохраняет
- [ ] Своё название отображается стилизованно (жёлтый карандаш, tooltip)
- [ ] Сохранения живут в settings JSON и не теряются между сессиями
- [ ] Страница «Параметры» работает без регрессии
- [ ] lint && tsc проходят
