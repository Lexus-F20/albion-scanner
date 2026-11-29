# Торговый сканер Albion

Фанатский набор инструментов для Albion Online. Не связан с Sandbox Interactive.

| Папка | Что это |
|---|---|
| [`site/`](site/) | Сайт: сделки, цены, рейс, крафт, аналитика, мой рынок, PvP и топы. Работает в браузере, сервер не нужен. |
| [`site/proxy/`](site/proxy/) | Мини-прокси на Cloudflare для вкладки PvP на сайте |
| [`bot/`](bot/) | Discord-бот и сканер сделок на Python: уведомления, килборд, регир, топы |
| [`app/`](app/) | Android-приложение (Capacitor) — тот же сайт, PvP без прокси |

## Публикация сайта (Cloudflare Pages)
Workers & Pages → Create → Pages → Connect to Git → этот репозиторий:
- Framework preset: **None**
- Build command: *пусто*
- Build output directory: **`site`**

После каждого push в `main` сайт обновляется сам.

## Секреты
Токены бота (`bot/config.json`) и ключ подписи приложения (`app/albion-release.keystore`,
`app/keystore.properties`) в репозиторий **не попадают** — они в `.gitignore`. Храни их отдельно.
