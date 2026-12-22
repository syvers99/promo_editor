#!/usr/bin/env bash
# Тестовые curl-запросы к API промоакций (таблица `promotions`, см. promotions.md).
# Запустить dev-сервер: npm run dev, затем выполнять команды из корня проекта.

# Создание тестовой промоакции (POST /api/promotions → 201, вернёт объект с id)
curl -X POST http://localhost:3000/api/promotions \
  -H "Content-Type: application/json" \
  -d '{
    "type": "cashback",
    "name": "Кэшбэк 10% на первый месяц",
    "description": "Тестовая промоакция: кэшбэк 10% за оплату тарифа",
    "channel": "app",
    "settings": "{\"screens\":[\"main\",\"payment\"],\"banner\":\"promo_10.png\"}",
    "class": "CashbackPromo",
    "active": true,
    "duration": 30,
    "start_datetime": "2026-12-01T00:00:00Z",
    "end_datetime": "2026-12-31T23:59:59Z",
    "priority": 10,
    "campaign": "winter-2026",
    "join_start_datetime": "2026-11-25T00:00:00Z",
    "join_end_datetime": "2026-12-25T23:59:59Z",
    "extended_description": "Кэшбэк поступит на счёт в течение 3 рабочих дней",
    "auto_consent": false
  }'

# Список всех промоакций
curl http://localhost:3000/api/promotions

# Только активные
curl "http://localhost:3000/api/promotions?active=true"

# Одна промоакция по id (подставьте id из ответа на POST)
curl http://localhost:3000/api/promotions/1

# Частичное обновление (PATCH)
curl -X PATCH http://localhost:3000/api/promotions/1 \
  -H "Content-Type: application/json" \
  -d '{"priority": 20, "active": false}'

# Удаление (→ 204)
curl -X DELETE -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/promotions/1

# ─────────────────────────────────────────────────────────────────────────────
# Вид экрана «Параметры промоакции» (таблица editor_layout, см. editor-layout.md)

# GET до первой записи → 404 {"error":"Вид не сохранён"} — штатный «вида ещё нет»
curl http://localhost:3000/api/ui-layout/promo-editor:params

# PUT первого вида: rev=0 — «строки на сервере нет» (→ 200 {scope, rev: 1, updatedAt})
curl -X PUT http://localhost:3000/api/ui-layout/promo-editor:params \
  -H "Content-Type: application/json" \
  -d '{
    "payload": {
      "v": 1,
      "sections": [
        { "id": "periods",  "title": "Сроки",                "keys": ["duration", "start_datetime", "end_datetime", "join_start_datetime", "join_end_datetime"] },
        { "id": "identity", "title": "Идентификатор и статус", "keys": ["active", "auto_consent", "priority", "version"] },
        { "id": "main",     "title": "Основное",              "keys": ["type", "name", "description", "extended_description", "campaign", "technical_description", "class", "channel"] },
        { "id": "campaign", "title": "Кампания и служебные",  "keys": ["campaign", "technical_description", "class", "channel"] }
      ],
      "labels": { "name": "Название на экране", "priority": "Вес показа" },
      "hints":  { "priority": "Чем больше, тем раньше клиент увидит акцию" }
    },
    "rev": 0
  }'

# Повторный GET → 200 с тем же payload и rev=1; PUT устаревшим rev=0 → 409 с актуальными rev и payload
# (подставьте актуальный rev из ответа GET в следующий PUT → 200, rev вырастет)
curl -X PUT http://localhost:3000/api/ui-layout/promo-editor:params \
  -H "Content-Type: application/json" \
  -d '{"payload": {"v": 1, "sections": [{"id": "identity", "title": "Идентификатор и статус", "keys": ["active"]}]}, "rev": 1}'

# Ошибки валидации → 400 {"error":"Ошибка валидации","fields":{...}}: sections: [], заголовок > 80,
# пояснение > 160, > 64 записей в labels, лишнее поле в теле, неизвестный scope
curl -X PUT http://localhost:3000/api/ui-layout/promo-editor:params \
  -H "Content-Type: application/json" \
  -d '{"payload": {"v": 1, "sections": []}, "rev": 2}'
curl http://localhost:3000/api/ui-layout/other:screen

