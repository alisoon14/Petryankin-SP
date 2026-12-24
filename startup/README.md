# Учёт проектов застройки

Учебное React-приложение для практики разработки веб-модулей. Проект сохраняет
данные о проектах застройки в базе SQLite и предоставляет REST API.

Пользователи регистрируются по email и паролю; каждый аккаунт видит только свои
проекты. Схема 3D-застройки сохраняется в проекте и доступна для последующего
редактирования.

## Тема и модель

- **Тема:** учёт проектов застройки
- **Модель `Project`:** название, местоположение, статус, описание
- **Операции:** создание, просмотр и удаление
- **Хранилище:** SQLite для локального запуска; строку подключения можно заменить
  переменной `DATABASE_URL` для Azure SQL или другого совместимого хранилища

## Запуск backend

```powershell
cd startup/backend
python -m pip install -r requirements-dev.txt
python -m uvicorn pybot:app --reload --host 127.0.0.1 --port 8000
```

API: `http://localhost:8000`, документация Swagger:
`http://localhost:8000/docs`.

## Запуск frontend

```powershell
cd startup/frontend
npm install
npm run dev
```

Для production-сборки:

```powershell
npm run build
npm start
```

## Основные эндпоинты

- `GET /api/projects` — список проектов
- `POST /api/projects` — создание проекта
- `GET /api/projects/{id}` — просмотр своего проекта
- `PUT /api/projects/{id}` — изменение метаданных или схемы своего проекта
- `DELETE /api/projects/{id}` — удаление проекта
- `POST /api/auth/register` и `POST /api/auth/login` — регистрация и вход
- `GET /api/auth/me` и `POST /api/auth/logout` — профиль и выход
- `GET /health` — проверка состояния API

## Тестирование

```powershell
cd startup/backend
python -m pytest -v
```

Инструкция по публикации и обновлению приложения на VM: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

Не храните `.env`, пароли, ключи SMTP или строки подключения в репозитории.
Для локальной разработки frontend работает на `localhost`; на публичном сайте
регистрация и вход включаются только после настройки HTTPS.
