/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.resetPasswordTemplate.subject = "Пароль / Password | Albion Scanner";
  users.resetPasswordTemplate.body = `
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">Установи или сбрось пароль. / Set or reset your password.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#17181D" style="width:100%;min-width:0;background:#17181D;color:#F4F0E7;font-family:Arial,Helvetica,sans-serif">
  <tr><td align="center" style="padding:24px 12px">
    <!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#22242C" style="max-width:560px;background:#22242C;border:1px solid #494441;border-top:4px solid #E9BC70;border-radius:16px">
      <tr><td style="padding:26px 22px 0">
        <p style="margin:0;color:#E9BC70;font-size:18px;line-height:1.35;font-weight:bold">Albion Scanner</p>
        <p style="margin:6px 0 0;color:#C6C1B8;font-size:13px;line-height:1.45">albionscan.online</p>
      </td></tr>
      <tr><td style="padding:24px 22px 0">
        <h1 lang="ru" style="margin:0;color:#F4F0E7;font-size:24px;line-height:1.2">Установи пароль</h1>
        <p lang="en" style="margin:6px 0 0;color:#D0CAC1;font-size:17px;line-height:1.4">Set your password</p>
        <p lang="ru" style="margin:16px 0 0;color:#F4F0E7;font-size:15px;line-height:1.55">По ссылке можно создать новый пароль для аккаунта или заменить старый.</p>
        <p lang="en" style="margin:8px 0 0;color:#D0CAC1;font-size:15px;line-height:1.55">Use this link to create or reset your account password.</p>
      </td></tr>
      <tr><td style="padding:22px 22px 0">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td bgcolor="#E9BC70" style="background:#E9BC70;border-radius:8px;mso-padding-alt:14px 16px">
            <a href="{APP_URL}/account/#code={TOKEN}" style="display:inline-block;padding:14px 16px;color:#22180C;font-size:15px;line-height:1.35;font-weight:bold;text-decoration:none;mso-padding-alt:0"><span lang="ru">Задать пароль</span> / <span lang="en">Set password</span></a>
          </td>
        </tr></table>
        <p style="margin:12px 0 0;color:#D0CAC1;font-size:13px;line-height:1.5"><span lang="ru">Ссылка действует 15 минут.</span> / <span lang="en">Link expires in 15 minutes.</span></p>
      </td></tr>
      <tr><td style="padding:22px 22px 26px">
        <div style="border-top:1px solid #494441;padding-top:14px;color:#D0CAC1;font-size:13px;line-height:1.55">
          <p lang="ru" style="margin:0">Если ты не запрашивал письмо, просто проигнорируй его.</p>
          <p lang="en" style="margin:4px 0 0">If you didn’t request this email, you can ignore it.</p>
        </div>
      </td></tr>
    </table>
    <!--[if mso]></td></tr></table><![endif]-->
  </td></tr>
</table>`;
  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  users.resetPasswordTemplate.subject = "Пароль / Password | Albion Scanner";
  users.resetPasswordTemplate.body =
    '<p>Задай пароль для Albion Scanner. / Set your Albion Scanner password.</p>' +
    '<p><a href="{APP_URL}/account/#code={TOKEN}">Задать пароль / Set password</a></p>' +
    '<p>Ссылка действует 15 минут. Если ты не запрашивал письмо, проигнорируй его.</p>' +
    '<p>The link expires in 15 minutes. If you did not request this email, ignore it.</p>';
  app.save(users);
});
