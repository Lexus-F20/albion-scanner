/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.resetPasswordTemplate.subject = "Пароль / Password | Albion Scanner";
  users.resetPasswordTemplate.body =
    '<p>Задай пароль для Albion Scanner. / Set your Albion Scanner password.</p>' +
    '<p><a href="{APP_URL}/account/#code={TOKEN}">Задать пароль / Set password</a></p>' +
    '<p>Ссылка действует 15 минут. Если ты не запрашивал письмо, проигнорируй его.</p>' +
    '<p>The link expires in 15 minutes. If you did not request this email, ignore it.</p>';
  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  users.resetPasswordTemplate.subject = "Пароль для аккаунта Albion Scanner";
  users.resetPasswordTemplate.body = '<p>Задай новый пароль для Albion Scanner по ссылке:</p>' +
    '<p><a href="{APP_URL}/account/#code={TOKEN}">Задать пароль</a></p>' +
    '<p>Ссылка действует 15 минут. Если ты не запрашивал письмо, просто проигнорируй его.</p>';
  app.save(users);
});
