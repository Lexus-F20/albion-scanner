# Android-приложение «Albion сканер»

Это тот же сайт из папки `albion-site`, упакованный в настоящее Android-приложение (Capacitor).
Отличие от сайта: **вкладка PvP работает без прокси** — в приложении запросы идут напрямую через Android.

## Установка готового APK
1. Скинь файл `albion-scanner.apk` на телефон (Telegram, Google Диск, кабель — как удобно).
2. Открой его. Android попросит разрешить установку из этого источника — разреши.
3. Если Google Play Защита предупредит о неизвестном приложении — нажми «Всё равно установить»
   (так бывает со всеми приложениями не из Google Play).

Приложение подписано твоим собственным ключом (`albion-release.keystore`), поэтому новые версии
будут ставиться поверх старой без потери настроек и избранного.

## ⚠️ Ключ подписи
Файлы `albion-release.keystore` и `keystore.properties` лежат в отдельном архиве `albion-keys.zip`.
- **Сохрани их** в надёжном месте. Без них новая версия не встанет поверх старой — придётся удалять приложение.
- **Никому не отправляй и не выкладывай** в интернет: с ними можно выпустить поддельное «обновление».

## Как собрать новую версию самому
Нужны: Node.js 20+, JDK 21, Android SDK (проще всего поставить Android Studio).

```bash
cd albion-app
npm install
# положи albion-release.keystore и keystore.properties в папку albion-app
# увеличь versionCode (и versionName) в android/app/build.gradle
npm run sync                 # копирует сайт из ../albion-site и обновляет Android-проект
cd android
./gradlew assembleRelease    # Windows: gradlew.bat assembleRelease
```
Готовый файл: `android/app/build/outputs/apk/release/app-release.apk`.

Или открой папку `android` в Android Studio → Build → Generate Signed App Bundle / APK.

Или просто попроси меня — я соберу новую версию.

## Google Play
Для публикации в Google Play нужен аккаунт разработчика ($25 один раз) и файл AAB вместо APK:
`./gradlew bundleRelease`. Для себя и гильдии достаточно раздавать APK файлом.
