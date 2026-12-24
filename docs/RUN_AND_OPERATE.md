# Запуск и эксплуатация

## Требования

- Windows 10/11 или Linux;
- .NET 8 SDK;
- Node.js 22 или новее с npm;
- современный браузер с WebGL.

## Быстрый запуск в Windows

Запустите `start-local.bat` из корня репозитория. Скрипт установит npm-пакеты
по lock-файлу при необходимости, соберёт frontend, поднимет API и сайт и откроет
браузер.

- Приложение: `http://localhost:3000/`
- Backend API: `http://localhost:8000/`
- Swagger UI: `http://localhost:8000/docs`
- Проверка backend: `http://localhost:8000/health`

Оставьте открытыми окна backend и frontend. Для остановки нажмите `Ctrl+C` в
каждом окне.

## Ручной запуск

В первом окне PowerShell:

```powershell
$env:ASPNETCORE_URLS = 'http://127.0.0.1:8000'
dotnet run --project .\backend\Petryankin.Api.csproj --no-launch-profile
```

Во втором окне:

```powershell
npm.cmd ci --prefix .\frontend
npm.cmd --prefix .\frontend start
```

Для разработки frontend с live reload вместо `npm start` выполните
`npm.cmd --prefix .\frontend run dev`. Vite использует порт `5173`.

## Работа в приложении

1. Зарегистрируйтесь или войдите по email и паролю.
2. Создайте проект на главной странице.
3. В редакторе нарисуйте контур участка кликами по сцене; завершите его двойным
   кликом или клавишей Enter.
4. При необходимости сгенерируйте здания, выберите здание и настройте этажи.
5. Нажмите **Сохранить проект**; схема и параметры будут сохранены на сервере.
6. Вернитесь в кабинет, чтобы отредактировать метаданные или удалить проект.

## База данных и настройки

По умолчанию SQLite создаётся в `backend/startup.db`. Backend принимает
переменные окружения:

- `DATABASE_URL` — строка SQLite, например `sqlite:///C:/data/projects.db`;
- `ALLOWED_ORIGINS` — список frontend-origin, разделённый запятыми.

Пример временной настройки в PowerShell:

```powershell
$env:DATABASE_URL = 'sqlite:///C:/data/projects.db'
$env:ALLOWED_ORIGINS = 'http://localhost:3000,http://127.0.0.1:3000'
```

Не коммитьте пароли, токены и реальные строки подключения. По запросу владельца
проверка HTTPS отключена: авторизация по HTTP работает, но передача паролей и
токенов по публичной сети небезопасна. Для внешнего доступа используйте HTTPS.

## Резервное копирование

После первого запуска приложения создайте согласованную копию SQLite:

```powershell
.\backup-local-data.ps1
```

Копии сохраняются в `backups/`. Для восстановления остановите backend, сохраните
текущую базу отдельно и замените `backend/startup.db` нужной копией.

## Проверки

```powershell
dotnet test .\backend\tests\Petryankin.Api.Tests.csproj
npm.cmd ci --prefix .\frontend
npm.cmd --prefix .\frontend run build
```

Сценарии и ожидаемые результаты описаны в [TESTING.md](TESTING.md).
Порядок обновления VM приведён в [DEPLOYMENT.md](DEPLOYMENT.md).
