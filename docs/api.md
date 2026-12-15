# API

Базовый префикс — `/api`. Тела запросов и ответы — JSON, кроме скачивания вложений, потоковой генерации и ответов без тела. Идентификаторы карточек и пользователей — UUID. Схемы полей: `backend/src/tenders/tender.schema.ts`, `backend/src/auth/auth.schema.ts`; клиентские DTO — `client/src/types/tender.ts`.

Авторизация: `Authorization: Bearer <token>`. Регистрация и вход возвращают `{ user, token }`. Сессия действует 30 дней; в БД хранится SHA-256 хеш токена, пароль — scrypt с солью. Клиент сохраняет токен в `localStorage` под ключом `tender_app_token`.

В таблицах «Да» означает наличие `requireAuth` в текущем коде, «Нет» — отсутствие обязательной авторизации. Доска общая; обязательный токен не означает изоляцию карточек по пользователям.

## Состояние и аккаунт

| Метод | Путь | Токен | Назначение / тело |
|---|---|---|---|
| GET | `/health` | Нет | Готовность БД: 200 или 503 |
| POST | `/auth/register` | Нет | `{ email, password }`, создаёт пользователя и сессию (201) |
| POST | `/auth/login` | Нет | `{ email, password }`, возвращает пользователя и сессию |
| GET | `/auth/me` | Да | Текущий пользователь |
| GET | `/auth/users` | Да | Список пользователей для назначения ответственных |
| PATCH | `/auth/me` | Да | `{ nickname }` |
| PATCH | `/auth/password` | Да | `{ password }`, ответ 204 |
| POST | `/auth/logout` | Да | Удаляет текущую сессию, ответ 204 |

## Рабочая доска

Все пути ниже начинаются с `/api/tenders`.

| Метод | Путь | Токен | Назначение / тело |
|---|---|---|---|
| GET | `/` | Нет | Все карточки; с токеном также персональный признак закладки |
| POST | `/` | Нет | Создание карточки (201) |
| POST | `/import` | Да | `{ source, url, html? }`, создаёт карточку; нужен URL или HTML |
| GET | `/bookmarks` | Да | Мои закладки |
| GET | `/assigned/me` | Да | Назначенные мне карточки |
| GET | `/analysis` | Нет | Сохранённый анализ проигрышей |
| POST | `/analysis/refresh` | Да | Обновление анализа |
| PATCH | `/reorder` | Нет | `{ status, ids }`, порядок карточек |
| PATCH | `/:id` | Нет | Частичное изменение карточки |
| PATCH | `/:id/checklist` | Нет | `{ checklist: [{ id, title, checked }] }` |
| DELETE | `/:id` | Нет | Удаление карточки |
| POST | `/:id/archive` | Нет | Архивирование |
| POST | `/:id/restore` | Нет | Восстановление |
| POST | `/:id/technical-proposal/generate` | Да | `{ mode: "base" или "keyPoints" }`, ответ `{ text }` |
| POST | `/:id/technical-proposal/generate/stream` | Да | То же тело, поток `text/plain` |
| GET | `/:id/comments` | Нет | Комментарии |
| POST | `/:id/comments` | Да | `{ body }` |
| PATCH | `/:id/comments/:commentId` | Да | `{ body }`, редактирование своего комментария |
| GET | `/:id/attachments` | Нет | Метаданные вложений |
| POST | `/:id/attachments` | Да | `{ fileName, mimeType, size, dataBase64 }` |
| GET | `/:id/attachments/:attachmentId/download` | Нет | Скачивание файла |
| DELETE | `/:id/attachments/:attachmentId` | Да | Удаление вложения |
| PUT | `/:id/bookmark` | Да | Добавление личной закладки |
| DELETE | `/:id/bookmark` | Да | Удаление личной закладки |

Пример минимального тела для `POST /api/tenders`:

```json
{
  "customer": "Заказчик",
  "deadline": "2026-12-31",
  "title": "Разработка сайта",
  "declaredPrice": 10000,
  "ourPrice": 9000,
  "reduction": false
}
```

`status`: `active`, `archived`. `workflowStatus`: `in_progress`, `ready_to_submit`, `awaiting_result`, `passed`, `not_passed`, `not_held`, `cancelled`. `tenderSource`: пустая строка, `icetrade`, `goszakupki`. Даты передаются как `YYYY-MM-DD`, время как `HH:mm`. Дополнительные поля и defaults задаёт `tenderPayloadSchema`; изменения — `tenderPatchSchema`.

## Каталог

Все пути начинаются с `/api/catalog`, все маршруты таблицы требуют пользовательский токен.

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/` | Список с фильтрами и пагинацией |
| GET | `/sync` | Прогресс и ошибки по источникам |
| GET | `/control` | Управление и состояние Firefox |
| POST | `/sync` | Включить мониторинг и запустить цикл (202) |
| POST | `/sync/stop` | Остановить мониторинг |
| GET | `/:id` | Карточка каталога |
| GET | `/:id/events` | Последние 100 событий, новые первыми |
| POST | `/:id/assessment` | Поставить оценку в очередь (202) |
| POST | `/:id/board` | Перенести на доску; `{ boardTenderId, created }`, 201 для новой или 200 для существующей |

У списка обязателен `source=icetrade|goszakupki`. Остальные query-параметры:

- `page` (от 1), `search` (название, заказчик, номер).
- `monitoring=active|archived|all` (по умолчанию `active`).
- `development=1` — только вердикт `review`, по умолчанию `0`.
- `procedure`, `status`, `region`, `funding`, `complaint`; несколько значений разделяются `|`.
- `publishedFrom`, `publishedTo`, `deadlineFrom`, `deadlineTo` в формате `YYYY-MM-DD`.

Ответ: `{ items, total, page, pageSize, options }`, размер страницы фиксирован — 30. Поля каталога используют имена БД (`board_tender_id`, `ai_assessment` и другие); не следует считать их DTO рабочей доски.

## Firefox bridge

| Метод | Путь | Авторизация |
|---|---|---|
| POST | `/api/catalog/browser/pair` | Пользовательский Bearer; выдаёт `{ token }`, отзывает прежнее подключение |
| POST | `/api/catalog/browser/poll` | Отдельный Bearer расширения; получение заданий |
| POST | `/api/catalog/browser/result` | Bearer расширения; передача результата |
| POST | `/api/catalog/browser/disconnect` | Bearer расширения; отзыв подключения |

Ключ расширения действует 30 дней и не подходит для пользовательских API. Форматы служебных сообщений задаются в `backend/src/catalog/browser-bridge.ts` и `extensions/tenderboard-firefox/background.js`.

## Ошибки

Обычно ответ содержит `{ message }`. Ошибка Zod возвращает 400 и `issues`; 401 означает отсутствие сессии, 404 — отсутствие объекта, 409 — конфликт, 429 — лимит сервиса, 502/503 — недоступность зависимости или конфигурации. Отдельные маршруты используют пустой ответ 404. При инициализации БД API возвращает 503 с `Database is initializing`. После начала текстового потока ошибка завершает поток; отдельный JSON-ответ уже не отправляется.
