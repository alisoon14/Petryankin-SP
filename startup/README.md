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

### Быстрый запуск на Windows

Из PowerShell запусти единый скрипт:

```powershell
cd startup
.\start-local.ps1
```

Если PowerShell сообщает, что запуск скриптов запрещён, разреши запуск только
для текущего окна и повтори команду:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\start-local.ps1
```

При первом запуске скрипт создаст Python-окружение, установит зависимости
(если их ещё нет) и откроет backend и frontend в отдельных окнах. Сайт будет
доступен по адресу `http://localhost:3000/`, Swagger — `http://localhost:8000/docs`.
Оставь оба окна серверов открытыми; для остановки нажми `Ctrl+C` в каждом.

Данные локального приложения хранятся в `startup/backend/startup.db`, отдельно
от базы на VM и сохраняются после перезапуска. Файл базы не добавляется в Git.
Чтобы сделать копию базы, выполни:

```powershell
.\backup-local-data.ps1
```

Копии создаются в `startup/backups/` и не попадают в Git. Для восстановления
останови backend, сохрани текущий `startup.db` отдельно и замени его нужной
резервной копией.

### Ручной запуск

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
