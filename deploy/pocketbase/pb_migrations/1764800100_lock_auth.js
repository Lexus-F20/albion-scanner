/// <reference path="../pb_data/types.d.ts" />

// Staging only. The site must not expose the PocketBase admin/API directly.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.authRule = "verified = true";
  users.listRule = null;
  users.viewRule = null;
  users.createRule = null;
  users.updateRule = null;
  users.deleteRule = null;
  users.manageRule = null;
  users.authToken.duration = 1800;
  users.passwordResetToken.duration = 900;
  users.fields.getByName("password").min = 12;
  users.fields.getByName("password").max = 71;
  users.resetPasswordTemplate.subject = "Пароль для аккаунта Albion Scanner";
  users.resetPasswordTemplate.body = '<p>Задай новый пароль для Albion Scanner по ссылке:</p>' +
    '<p><a href="{APP_URL}/account/#code={TOKEN}">Задать пароль</a></p>' +
    '<p>Ссылка действует 15 минут. Если ты не запрашивал письмо, просто проигнорируй его.</p>';
  // Login alerts are not part of this restricted pilot. Save email quota for activation/recovery.
  users.authAlert.enabled = false;
  app.save(users);
});
