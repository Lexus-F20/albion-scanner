# Вход в Albion Scanner

Страница: https://albionscan.online/account/. Гость, синхронизация по коду и старые версии Android продолжают работать без аккаунта. Вход не копирует и не перезаписывает список покупок или настройки. Он также не связывает аккаунты по совпавшему адресу почты: при регистрации используй тот же способ входа, что и при первом посещении. Профиль хранит в сеансе адрес подтверждённой почты и идентификатор провайдера; пароль и письма подтверждения обрабатывает служба входа Auth0, а не Albion Scanner.

## Настройка владельцем

1. Создать приложение **Regular Web Applications** в [Auth0 Dashboard](https://manage.auth0.com/) для Albion Scanner. В Allowed Callback URLs поставить только `https://albionscan.online/api/account/callback`. Использовать клиентскую тайну, токены с подписью RS256 и Authorization Code. Не задавать Default Audience для этого потока.
2. Убедиться, что для приложения включена Database Connection `Username-Password-Authentication` (или указать имя своей). Разрешить регистрацию, выбрать политику надёжных паролей. Использовать [Universal Login](https://auth0.com/docs/customize/login-pages/universal-login) и оставить на форме ссылку восстановления пароля. Настроить [провайдер почты для рабочей среды](https://auth0.com/docs/customize/email/smtp-email-providers) и проверить доставку писем подтверждения и сброса пароля. До подтверждения email рабочий сайт не создаёт сеанс.
3. Для Google создать отдельный Google OAuth client типа Web application и подключить его к Social Connection `google-oauth2` в Auth0. Google redirect URI — точный URI из настройки соединения, обычно `https://<auth0-domain>/login/callback`, **не** callback Albion Scanner. Использовать собственные ключи Google, не ключи разработчика Auth0. Включить соединение для приложения и выполнить шаги публикации Google OAuth для нужной аудитории. [Инструкция для Google Social Connection](https://developer.auth0.com/resources/labs/authentication/google-social-connection-to-login).
4. В Cloudflare Workers & Pages → albion-scanner → Settings → Variables and Secrets задать:

   | Имя | Значение |
   | --- | --- |
   | `AUTH0_DOMAIN` | Домен Auth0 без протокола и слеша, например `tenant.eu.auth0.com` |
   | `AUTH0_CLIENT_ID` | Client ID приложения Auth0 |
   | `AUTH0_CLIENT_SECRET` | Client Secret приложения Auth0, тип **Secret** |
   | `AUTH0_GOOGLE_ENABLED` | `true` только после настройки Google Social Connection |

   Данные Google OAuth добавлять в Auth0, не в Worker. Ключи и пароли не класть в репозиторий и не отправлять в чате. Пока обязательных настроек нет, портал не предлагает ввод учётных данных. При необходимости отключить Google отдельно сменой `AUTH0_GOOGLE_ENABLED` на `false`.
5. На телефоне открыть страницу аккаунта в приватной вкладке и проверить: регистрация → письмо → вход → выход, восстановление пароля в отдельном сеансе, вход через Google и его отмена. Затем проверить, что «Мой рынок» и синхронизация по коду работают и без входа. На тестовых Cloudflare preview-адресах настоящий вход отключён.

## Контур безопасности

OIDC Authorization Code + PKCE, проверка одноразового выданного провайдером кода, state, nonce, подписи и полей ID token. Токены провайдера не сохраняются. Вместо них сайт выдаёт Cookie с атрибутами Secure, HttpOnly и SameSite=Lax. Данные сеанса удаляются при выходе или истечении 12 часов. Старая синхронизация хранится отдельно и не переводится на аккаунты автоматически. Выход завершает сеанс Albion Scanner, а не сеанс Google или Auth0.
