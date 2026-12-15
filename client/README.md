# Клиент Tender Board

React + TypeScript + Vite. Запросы к рабочей доске и аккаунту выполняются через RTK Query; страница каталога также использует прямые запросы. Интерфейс оформлен Tailwind CSS и CSS-переменными темы, перетаскивание — через dnd-kit.

Установка зависимостей выполняется из корня монорепозитория: `npm ci`. Для работы нужен запущенный API и PostgreSQL — см. [основной README](../README.md).

## Команды из корня

```bash
npm run dev-client
npm run build --workspace client
npm run lint --workspace client
npm run preview --workspace client
```

Dev-сервер доступен на `http://localhost:5173`, `/api` проксируется на `http://localhost:4000`. Для другого API задайте `VITE_API_URL` в `client/.env.local`, например `VITE_API_URL=http://localhost:4001`. Значение должно быть без `/api` и завершающего `/`. Настройка встраивается при сборке; proxy Vite не действует в `preview` и опубликованной сборке.

## Структура

| Путь в `src/` | Назначение |
|---|---|
| `App.tsx` | Выбор страницы по pathname и проверка сессии |
| `pages/` | Каталог, регистрация/вход и профиль |
| `features/tenders/components/` | Доска, карточки и модальные окна |
| `features/tenders/lib/` | Подготовка формы, статусы и чтение потока ИИ |
| `services/` | RTK Query API, URL и токен |
| `components/ui/` | Общие элементы интерфейса |
| `types/tender.ts` | Типы API доски и аккаунта |
| `hooks/`, `utils/` | Навигация, тема, форматирование и файлы |
| `store.ts` | Redux store и middleware RTK Query |

Маршруты: `/`, `/catalog`, `/profile`, `/login`, `/register`. Навигация реализована собственными `usePathname` и `navigate`; при размещении нужен SPA fallback на `index.html`. Токен хранится в `localStorage` (`tender_app_token`), тема управляется `useTheme`.

[Настройки](../docs/configuration.md) · [API](../docs/api.md) · [Развёртывание и проверки](../docs/development.md)
