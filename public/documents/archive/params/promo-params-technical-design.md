# Техническая спецификация: Редизайн экрана «Параметры промоакции» (`ParamsScreen`)

**Статус:** Согласовано (Final для Implementation Planner)  
**Дата:** 2026-12-16  
**Основание:** `promo-params-technical-design-draft.md` (все 5 открытых вопросов согласованы)

---

## 1. Архитектура и согласованные решения

### 1.1. Ключевая концепция
Редизайн экрана **«Параметры промоакции»** (`src/components/promo-editor/ParamsScreen.tsx`) разделяет экран на два явных режима:
1. **Рабочий режим (по умолчанию):** чистая форма заполнения **17 существующих параметров** `PromoParams`. Грипы перетаскивания, карандаши переименования, кнопка `+ Раздел` и удаление разделов скрыты; подсказки `.pe-hint` раскрываются по `:focus-within`.
2. **Режим настройки вида (`layoutEditMode`):** переключатель в тулбаре открывает инструменты кастомизации макета (drag-and-drop секций и полей, inline-переименование секций, полей и **подсказок `hint`**, добавление и удаление пустых `custom-` разделов, сброс вида) и делает все подсказки `.pe-hint` видимыми.

### 1.2. Зафиксированные решения (из согласования)
- **Q-1 (Состав полей):** Строго **17 реальных полей** `PromoParams` (`type`, `name`, `description`, `channel`, `class`, `active`, `auto_consent`, `priority`, `duration`, `campaign`, `technical_description`, `extended_description`, `start_datetime`, `end_datetime`, `join_start_datetime`, `join_end_datetime`, `version`). Демо-поля прототипа (`image_url`, `external_id`, `is_default`) **не добавляются**.
- **Q-2 (Редактирование `hint`):** В `layoutEditMode` добавляется inline-редактирование текста подсказки поля через существующий `order.renameHint(key, next)`.
- **Q-3 (Удаление пустых `custom-` разделов):** Помимо `addSection()` и общего `reset()`, реализуется удаление отдельного **пустого** пользовательского раздела (`isCustomSection(id) && section.keys.length === 0`).
- **Q-4 (`ScreenHero`):** `ScreenHero.tsx` остаётся минималистичным без блока цифр/статистики (изменения в `ScreenHero.tsx` не требуются).
- **Q-5 (Кнопка сохранения):** Кнопка «Сохранить промоакцию» в `ScreenHero` не дублируется — сохраняется текущая навигация сохранения (`SaveScreen` и нижняя/боковая панель).

---

## 2. Database Design

**Изменения схемы БД и миграции не требуются.** Используются существующие таблицы SQLite (`src/lib/db.ts`): `promotions`, `editor_layout`, `promotion_layouts`. Пользовательские разделы (`custom-*`), названия и подсказки (`sections`, `labels`, `hints`) сохраняются в JSON-колонке `payload`.

---

## 3. API Specification

**Изменения серверных эндпоинтов не требуются.** Используются существующие маршруты:
- `POST /api/promotions`, `PATCH /api/promotions/[id]` (ошибки валидации: `400 { error, fields }`).
- `GET/PUT /api/ui-layout/promo-editor:params` (оптимистичная блокировка по `rev`, лимит 32 KiB).
- `GET/PUT /api/promotions/[id]/layout` (лимит 256 KiB).

---

## 4. Business Logic Specification

### 4.1. Режим настройки вида (`layoutEditMode`)
- Локальное состояние `ParamsScreen`: `const [layoutEditMode, setLayoutEditMode] = useState(false);`.
- **Рабочий режим (`false`):**
  - Грипы `.pe-grip`, кнопки переименования `✎` (раздела, поля, подсказки), кнопка `+ Раздел`, кнопка удаления пустого `custom-` раздела и `Сбросить вид` скрыты; drag-and-drop отключён.
  - Подсказки `.pe-hint` скрыты и плавно раскрываются при `:focus-within` на карточке поля.
- **Режим настройки вида (`true`):**
  - Контейнер получает класс `pe-layout-edit-on`.
  - Отображаются грипы (если строка поиска пуста), кнопки `✎` для названия раздела, названия поля и подсказки `.pe-hint`, кнопка `+ Раздел`, кнопка удаления пустого `custom-` раздела (`section.keys.length === 0 && isCustomSection(section.id)`), кнопка `Сбросить вид`.
  - Все `.pe-hint` всегда видимы; в `editMode` показывается `editHint`.

### 4.2. Тулбар и фильтрация
1. **Поиск:** фильтрация в реальном времени (case-insensitive) по `order.labelFor(key)`, `key`, `order.hintFor(key)` и `section.title`. При совпадении по `section.title` отображаются все поля раздела; иначе — только совпавшие поля. При непустом поиске drag-and-drop отключается; при 0 совпадений выводится empty-state с кнопкой «Сбросить поиск».
2. **Чекбокс «Показывать пустые разделы» (`showEmptySections`):** управляет показом разделов без видимых полей (в `layoutEditMode` пустые разделы остаются видимыми как drop-зоны).
3. **Переключатель «Настройка вида»:** переключает `layoutEditMode`.
4. **`+ Раздел` (в `layoutEditMode`):** вызывает `order.addSection('Новый раздел')` и раскрывает созданный раздел.
5. **`Сбросить вид` (в `layoutEditMode`):** открывает `ConfirmModal`, по подтверждению вызывает `order.reset()`.

### 4.3. Удаление пустого пользовательского раздела (`removeSection`)
- В `useParamsLayout.ts` (и/или чистый хелпер в `layoutView.ts`) добавляется метод `removeSection(sectionId: string)`:
  - Разрешён **только** если `isCustomSection(sectionId)` и в секции нет полей (`keys.length === 0`).
  - Удаляет секцию из `layout.sections` и вызывает `commit(next)`.
  - Системные секции (`identity`, `main`, `campaign`, `periods`) и непустые секции удалять нельзя.

### 4.4. Карточки 17 параметров, контролы и навигация к ошибкам
- Сетка внутри секции: 2 колонки (`repeat(2, minmax(0, 1fr))`), 1 колонка на `< 720px`.
- 5 обязательных полей (`type`, `name`, `description`, `channel`, `class`) помечаются `*` и бейджем `Обязат.`.
- `active` и `auto_consent` рендерятся как переключатели `.pe-switch`.
- Поля с `PARAM_META[key].max` показывают счётчик `len/max` (класс `.over` при `len > max`).
- Карточка получает `.has-error` при наличии `fieldErrors[key]`; ввод очищает ошибку через `onClearServerError(key)`.
- Сохраняются якоря `id="param-${key}"` (или `data-param-key`) и автоматическое раскрытие свёрнутой секции при вызове `gotoParamField(key)` из `SaveScreen` / `IssuesModal`.

---

## 5. Module Specification

| Файл | Назначение изменений |
|---|---|
| `src/lib/promoEditor/layoutView.ts` | При необходимости — чистая функция удаления пустого `custom-` раздела; экспорт `isCustomSection` |
| `src/lib/promoEditor/paramsFilter.ts` *(новый, опц.)* | Чистый хелпер фильтрации секций/полей по поисковому запросу для удобного unit-тестирования |
| `src/components/promo-editor/useParamsLayout.ts` | Добавить `removeSection(id: string)` (удаление только пустых `custom-` секций), экспортировать `isCustomSection` |
| `src/components/promo-editor/ParamsScreen.tsx` | Тулбар (поиск, `showEmptySections`, `layoutEditMode`, `+ Раздел`, `Сбросить вид` через `ConfirmModal`), карточки `.pe-field`, переключатели `.pe-switch`, счётчики `len/max`, inline-редактирование `hint` (`renameHint`), кнопка удаления пустого `custom-` раздела |
| `src/components/promo-editor/PromoEditor.tsx` | Проверить `gotoParamField` (раскрытие свёрнутой секции при переходе к ошибке поля) |
| `src/app/globals.css` | Стили `.pe-params-toolbar`, `.pe-field`, `.pe-field::before`, `.pe-switch`, `.pe-hint` (`:focus-within` и `.pe-layout-edit-on`), `.pe-char-count`, `.pe-empty-section`, `.pe-req-tag` для светлой и тёмной (`html.dark`) тем |
| `src/components/promo-editor/ScreenHero.tsx` | **Без изменений** (согласно Q-4 и Q-5) |


---

## 6. Validation & Error Handling

- **Серверная валидация (`src/lib/promotionSchema.ts`):** `type` (1..50), `name` (1..255), `description` (1..255), `channel` (1..10), `class` (non-empty), `campaign` (<=50), `technical_description` (<=255), `extended_description` (<=255), `priority` / `version` (int), `duration` (int >= 1), 4 даты (ISO 8601).
- **Клиентская визуальная валидация:** счётчик `len/max` (`.over` при `len > max`), подсветка `.has-error` и текст из `fieldErrors[key]`, сброс серверной ошибки через `onClearServerError(key)`.
- **Валидация макета (`layoutSchema.ts`):** `SECTION_TITLE_MAX = 80`, `FIELD_LABEL_MAX = 80`, `FIELD_HINT_MAX = 200`, 32 KiB на scope. При вводе пустого `hint` в `renameHint` — сброс к дефолтному значению из `PARAM_META[key].hint` (существующее поведение `useParamsLayout`).

---

## 7. Security Specification

- Исключительно стандартный JSX-рендеринг без `dangerouslySetInnerHTML`.
- Санитизация текстов макета через `cleanText` и серверная Zod-валидация (`layoutPutSchema` / `promotionLayoutsPutSchema`).
- Белый список полей при отправке промоакции (`buildPromotionPayload`).

---

## 8. Testing Specification

- **Unit-тесты (`npm test`):**
  - Проверка `PROMO_GROUPS` и `PARAM_META` (ровно 17 уникальных ключей `PromoParams`).
  - Тесты для `removeSection` (удаляет только пустую `custom-` секцию, игнорирует системные и непустые).
  - Тесты для `filterPromoSections` (поиск по `label`, `key`, `hint`, `section.title`, регистронезависимость, `showEmptySections`).
- **Обязательные команды проверки:** `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
- **Ручная проверка:** рабочий режим vs `layoutEditMode`, inline-редактирование `hint`, добавление и удаление пустого `custom-` раздела, drag-and-drop, поиск, `ConfirmModal` сброса вида, `.pe-switch`, `len/max`, `gotoParamField` с раскрытием свёрнутой секции, светлая и тёмная темы, адаптив 2 → 1 колонка.

---

## 9. Implementation Plan (для Implementation Planner)

1. **Модель и хелперы (`src/lib/promoEditor/`):**
   - Добавить чистый хелпер фильтрации секций/полей (и при необходимости удаления пустой `custom-` секции).
   - Покрыть unit-тестами в `src/lib/promoEditor/__tests__/`.
2. **Хук макета (`src/components/promo-editor/useParamsLayout.ts`):**
   - Экспортировать `isCustomSection` и добавить `removeSection(id)` (удаление только пустых `custom-` секций).
3. **Стили (`src/app/globals.css`):**
   - Реализовать стили для `.pe-params-toolbar`, `.pe-field`, `.pe-field::before`, `.pe-switch`, `.pe-hint` (по `:focus-within` и `.pe-layout-edit-on`), `.pe-char-count`, `.pe-empty-section`, `.pe-req-tag` в светлой и тёмной темах.
4. **Компонент экрана (`src/components/promo-editor/ParamsScreen.tsx`, `PromoEditor.tsx`):**
   - Внедрить тулбар (поиск, `showEmptySections`, `layoutEditMode`, `+ Раздел`, `Сбросить вид` через `ConfirmModal`).
   - Внедрить карточки `.pe-field`, переключатели `.pe-switch`, счётчики `len/max`, inline-редактирование `hint` (`renameHint`) и кнопку удаления пустого `custom-` раздела.
   - Проверить `gotoParamField` в `PromoEditor.tsx` (раскрытие свёрнутой секции при переходе к ошибке).
5. **Верификация:** прогон `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` и проверка по чек-листу.

