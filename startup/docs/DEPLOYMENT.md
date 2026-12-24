# Развёртывание и обновление на Yandex Cloud VM

Документ описывает текущий учебный стенд: React frontend, FastAPI backend,
SQLite и Nginx на одной Ubuntu VM. Приложение доступно по HTTP:
`http://153.51.177.89/`.

> Backend сейчас работает на FastAPI, не на ASP.NET. На VM используется SQLite,
> не отдельная управляемая облачная база данных.

## Однократная настройка доступа GitHub → VM

На VM создан отдельный SSH deploy key с доступом только на чтение. Его публичную
часть нужно один раз добавить в GitHub:

1. Открой репозиторий
   [alisoon14/Petryankin-SP](https://github.com/alisoon14/Petryankin-SP).
2. Перейди в **Settings → Deploy keys → Add deploy key**.
3. Название, например: `Yandex Cloud VM deploy`.
4. Вставь публичный ключ:

   ```text
   ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMxpSpCioKH0XwGmu4/DTp3X5Hs/cypLdSmckuZq9T8+ petryankin-sp-deploy
   ```

5. Не включай **Allow write access** — VM нужно только читать репозиторий.
6. Нажми **Add key**.

Приватная часть ключа хранится только на VM. Не копируй её в GitHub, репозиторий
или чат.

## Обновление после изменений в GitHub

Сначала отправь нужные изменения в ветку `master` репозитория
`alisoon14/Petryankin-SP`. Затем в PowerShell на своём компьютере выполни одну
команду:

```powershell
ssh -i "$env:USERPROFILE\.ssh\id_ed25519" alisoon@153.51.177.89 '~/update-petryankin.sh'
```

Если SSH-ключ на компьютере называется иначе или лежит в другом месте, замени
путь после `-i`. Если публичный IP VM изменился, замени IP в команде.

Скрипт на VM:

1. получает последние изменения из `origin/master` через read-only deploy key;
2. останавливается, если обнаруживает незакоммиченные расхождения в рабочей
   копии, вместо того чтобы молча их перезаписывать;
3. устанавливает Node-зависимости по lock-файлу и собирает React;
4. перезапускает backend-службу `petryankin-api`;
5. обновляет файлы сайта и 3D-редактора для Nginx.

Во время выполнения дождись сообщения `Обновление успешно`. Не закрывай окно
PowerShell раньше.

## Проверка после обновления

- Сайт: `http://153.51.177.89/`
- API health-check: `http://153.51.177.89/health`

Swagger не опубликован через Nginx. Для безопасного временного доступа создай
SSH-туннель в отдельном PowerShell окне:

```powershell
ssh -L 8000:127.0.0.1:8000 -i "$env:USERPROFILE\.ssh\id_ed25519" alisoon@153.51.177.89
```

Пока это подключение открыто, документация API доступна на компьютере по адресу
`http://127.0.0.1:8000/docs`.

HTTPS пока не настроен. Не отправляй через HTTP пароли, ключи или другие
чувствительные данные.

## Если обновление не сработало

- **`Permission denied (publickey)` от GitHub** — проверь, что публичный ключ
  добавлен именно в Deploy keys нужного репозитория и запись read-only.
- **SSH не подключается к VM** — проверь IP, статус VM и наличие локального
  приватного SSH-ключа, указанного через `-i`.
- **Скрипт сообщает о локальных изменениях** — не запускай `git reset` и не
  удаляй базу. Подключись к VM и сначала посмотри состояние:

  ```powershell
  ssh -i "$env:USERPROFILE\.ssh\id_ed25519" alisoon@153.51.177.89
  ```

  Затем на VM:

  ```bash
  cd ~/Petryankin-SP
  git status --short
  ```

- **Сайт не открывается** — проверь, что в сетевой группе VM разрешён входящий
  TCP-порт 80. Для SSH снаружи нужен TCP-порт 22; по возможности ограничь его
  своим IP.

## Службы на VM

Посмотреть статус можно после SSH-подключения:

```bash
sudo systemctl status petryankin-api
sudo systemctl status nginx
```

Логи backend:

```bash
sudo journalctl -u petryankin-api -n 100 --no-pager
```
