# Торговый сканер Albion

Фанатский набор инструментов для Albion Online. Не связан с Sandbox Interactive.

| Папка | Что это |
|---|---|
| [`site/`](site/) | Сайт: сделки, цены, рейс, крафт, аналитика, мой рынок, PvP и топы. Работает в браузере, сервер не нужен. |
| [`worker/`](worker/) | Cloudflare Worker: раздаёт сайт и работает прокси для вкладки PvP |
| [`site/proxy/`](site/proxy/) | Отдельный прокси — нужен, только если сайт выложен не на Cloudflare Workers |
| [`bot/`](bot/) | Discord-бот и сканер сделок на Python: уведомления, мгновенные сделки из потока цен, килборд, регир, топы |
| [`app/`](app/) | Android-приложение (Capacitor) — тот же сайт, PvP без прокси |

## Публикация сайта (Cloudflare Workers)
Репозиторий уже настроен: `wrangler.jsonc` раздаёт сайт из папки `site/`, а `worker/index.js`
работает прокси к API игры по адресу `/gi/...` — поэтому вкладка PvP на сайте работает сразу,
ничего вставлять не нужно.

Workers & Pages → Create → **Import a repository** → этот репозиторий → все поля оставить как есть
(Build command пусто, Deploy command `npx wrangler deploy`) → Deploy.
Адрес будет вида `albion-scanner.<твой-ник>.workers.dev`. После каждого push в `main` сайт обновляется сам.

Чтобы пускать на сайт только своих: в настройках Worker → Domains & Routes → у адреса workers.dev
включи **Cloudflare Access** и укажи разрешённые почты.

## Секреты
Токены бота (`bot/config.json`) и ключ подписи приложения (`app/albion-release.keystore`,
`app/keystore.properties`) в репозиторий **не попадают** — они в `.gitignore`. Храни их отдельно.
