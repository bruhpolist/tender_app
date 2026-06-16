# Tender Board

Fullstack-приложение для управления тендерами: React + TypeScript + RTK Query + Tailwind на клиенте, Node.js + Express + PostgreSQL на сервере.

## Запуск

1. Поднять базу:
   ```bash
   docker compose up -d
   ```
2. Запустить backend:
   ```bash
   cd backend
   npm install
   npm run dev
   ```
3. Запустить client:
   ```bash
   cd client
   npm install
   npm run dev
   ```

Клиент откроется на `http://localhost:5173`, API работает на `http://localhost:4000`.
PostgreSQL из Docker проброшен на `localhost:5433`, чтобы не конфликтовать с локальным Postgres на стандартном порту `5432`.
