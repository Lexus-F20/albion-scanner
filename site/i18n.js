"use strict";
/* Английская версия: язык выбирается по браузеру (или кнопкой RU/EN), текст на странице подменяется по словарю.
   Названия предметов берутся английские из файлов игры (см. nameOf в app.js). */

const LANG = (() => {
  const requested = new URLSearchParams(location.search).get("lang");
  if (requested === "ru" || requested === "en") return requested;
  try { const s = localStorage.getItem("lang"); if (s) return JSON.parse(s); } catch { /* нет доступа */ }
  return (navigator.language || "ru").toLowerCase().startsWith("ru") ? "ru" : "en";
})();
const LOCALE = LANG === "en" ? "en-US" : "ru-RU";

const I18N = {
  "Вход в аккаунт Albion Scanner": "Sign in to Albion Scanner",
  "Торговый сканер Albion Online": "Albion Online trading scanner",
  "РЫНОК ALBION ONLINE": "ALBION ONLINE MARKET",
  "Сравни цены по городам и на Чёрном рынке. Узнай, сколько принесёт рейс после комиссий и расходов.": "Compare city and Black Market prices. See what a haul earns after fees and travel costs.",
  "Избранное": "Favorites",
  "Сравни цены по городам, найди сделки и оцени чистую прибыль рейса. Рынки Европы, Америки и Азии.": "Compare city prices, find deals and estimate net trip profit. Europe, Americas and Asia markets.",
  "С чего начать торговлю в Albion Online": "Getting started with trading in Albion Online",
  "Сравни цены по городам": "Compare city prices",
  "на своём сервере. Проверь, что тир, зачарование и качество совпадают, а обе цены свежие.": "on your server. Match tier, enchantment and quality, and check that both quotes are fresh.",
  "Посчитай прибыль за рейс": "Estimate profit per trip",
  "после налогов и расходов. Используй свободный вес из окна персонажа, а не вес маунта отдельно.": "after taxes and costs. Enter the spare carrying capacity shown in your character window.",
  "Проверь заявки Чёрного рынка Caerleon": "Check Caerleon Black Market buy orders",
  "если собираешься продать экипировку NPC. Учитывай объём заявки и риск пути.": "if you plan to sell equipment to the NPC. Consider the order size and route risk.",
  "Не знаешь, что взять для первого рейса?": "Not sure what to bring on your first trip?",
  "Пройди первую сделку на небольшую сумму": "Start with a small first trade",
  "Цены присылают игроки, поэтому перед покупкой сверяй их в игре.": "Prices come from players, so verify them in-game before buying.",

  "Избранные маршруты": "Favorite routes", "Сохранить маршрут": "Save route",
  "Сканируются только эти два рынка. Остальные настройки поиска сохранены.": "Only these two markets are scanned. Other search settings stay unchanged.",
  "Опасный маршрут. Если включён фильтр безопасных маршрутов, сделок не будет.": "Risky route. The safe-routes filter excludes it when enabled.",
  "Нажми на сохранённый маршрут, чтобы просканировать только его. Избранное хранится в этом браузере отдельно для каждого сервера.": "Tap a saved route to scan it. Favorites are saved in this browser separately for each server.",
  "Моя закупка": "My shopping list", "Обновить цены закупки": "Refresh shopping prices",
  "Что выгодно купить?": "What should I buy?",
  "Albion Scanner — цены, торговля и калькуляторы Albion Online": "Albion Scanner — Albion Online prices, trading and calculators",
  "К содержимому": "Skip to content",
  "Разделы сканера": "Scanner sections",
  "Количество": "Quantity",
  "Переработка улова": "Catch processing",
  "Добавь рыбу в инвентарь. Сравнение учитывает покупку водорослей, остаток нарезки и налог при продаже в заявки.": "Add fish to your inventory. The comparison includes seaweed costs, leftover chopped fish and tax on sales to buy orders.",
  "Сборы за переработку всей партии": "Processing fees for the whole batch",
  "Инструменты и руководства": "Tools and guides",
  "Цены и рынок Albion Online": "Albion Online market prices",
  "Калькулятор крафта Albion Online": "Albion Online crafting calculator",
  "Торговые маршруты Albion Online": "Albion Online trade routes",
  "Чёрный рынок Albion Online": "Albion Online Black Market",
  "Калькулятор фермы Albion Online": "Albion Online farming calculator",
  "Калькулятор зачарования Albion Online": "Albion Online enchanting calculator",
  "PvP и статистика гильдий Albion Online": "Albion Online PvP and guild statistics",
  "Как заработать серебро в Albion Online": "How to earn silver in Albion Online",
  "Импорт скриншота": "Import a screenshot", "Распознать текст": "Recognize text", "Подтвердить импорт": "Confirm import",
  "Проверь строки: название или ID | количество | качество (1–5)": "Review rows: name or ID | quantity | quality (1–5)",
  "Выбери изображение до 12 МБ.": "Select an image up to 12 MB.", "Загружаю модуль распознавания…": "Loading text recognition…",
  "Проверь названия, количество и качество.": "Review names, quantities and quality.",
  "Распознавание недоступно. Строки можно ввести вручную.": "Recognition unavailable. Enter the rows manually.",
  "Вложения в остров": "Island investment", "Количество мест": "Number of slots",
  "Подобрать торговый рейс": "Find a trade trip", "Доступное время, мин": "Available minutes", "Город отправления": "Departure city",
  "Нет подходящего рейса.": "No matching trip.", "Рассчитай свежие маршруты в планировщике.": "Calculate fresh routes in the trip planner.",
  "Фоновая проверка цены": "Background price alert", "Тихие часы с": "Quiet hours from", "Целевая цена": "Target price",
  "Фоновая проверка включена.": "Background alert enabled.", "Фоновая проверка отключена.": "Background alert disabled.",
  "Браузер не разрешил фоновую проверку.": "Browser denied background alerts.", "Нет разрешения на уведомления.": "Notifications permission required.",
  "Объединить инвентарь и дневник": "Merge inventory and gathering history",

  "Дневник добычи": "Gathering journal", "Сохранить оценку сессии": "Save session valuation",
  "Личный банк": "Personal bank",
  "Предметы в банке": "Items in the bank",
  "Сохранить в личный банк": "Save to personal bank",
  "Вернуть предмет": "Undo removal",
  "Храни предметы и сравнивай, где их выгоднее продать. Для переноса на другое устройство используй синхронизацию по коду.": "Store items and compare where to sell them. Use sync by code to bring them to another device.",
  "Инвентарь": "Inventory", "Оценка инвентаря и добычи": "Inventory and gathering valuation",
  "Сравни чистую выручку от продажи в заявки. Котировки берутся с выбранного сервера.": "Compare net proceeds from selling to buy orders on the selected server.",
  "Добавить предмет": "Add item", "Время добычи, мин": "Gathering time, min", "Расходы, серебро": "Expenses, silver",
  "Сравнить города": "Compare cities", "Частичные суммы помечены отдельно. Доступный объём заявок неизвестен.": "Partial totals show their coverage. Buy order quantities are unavailable.",
  "Позиции с ценой": "Items with quotes", "Старейшая цена": "Oldest quote", "Чистая выручка": "Net proceeds",
  "Список пуст.": "Your list is empty.", "Выбери предмет из списка.": "Choose an item from the list.",
  "Максимум 100 позиций и 1 000 000 единиц на позицию.": "Up to 100 lines and 1,000,000 units per line.",
  "Добавь хотя бы один предмет.": "Add at least one item.", "Лучшая полная оценка:": "Best complete valuation:",
  "Нет города с ценами для всех позиций.": "No city has quotes for every line.",
  "Не удалось загрузить цены. Попробуй ещё раз.": "Could not load prices. Try again.",
  "Обзор": "Overview", "Торговый обзор": "Trading overview",
  "Режим «Чёрный рынок»": "Black Market mode",
  "Проверяем только мгновенную продажу в заявки Чёрного рынка Caerleon. Маршрут может быть опасным. Здесь фильтр безопасных маршрутов не применяется, но сохранённые настройки не меняются.":
    "This scan checks only instant sales to buy orders at Caerleon's Black Market. The route can be risky. The safe-routes filter is not used in this mode, but your saved settings are unchanged.",
  "Вернуться к обычному сканированию": "Return to the regular scanner",
  "Лучшие свежие цены": "Best recent quotes", "Обновить котировки": "Refresh quotes", "Цены по городам": "Prices by city",
  "Котировки показаны отдельно. Цена продажи указана до налогов, это не чистая прибыль.": "Quotes are shown separately. The sale price is before tax, not net profit.",
  "цены и торговля в Albion Online": "Albion Online prices and trading",
  "Основные разделы": "Explore Albion Scanner", "Торговые маршруты": "Trade Routes", "Оценка инвентаря": "Inventory Valuation",
  "Обзор рынка": "Market overview", "Быстрая навигация": "Quick navigation", "Быстрые действия": "Shortcuts",
  "Рейсы": "Trips", "Ещё": "More", "Действия": "Actions", "Подробности сканирования": "Scan details",
  "Рынок, производство и личный капитал в одном месте.": "Market, crafting and personal finances in one place.",
  "Настроить виджеты": "Customize widgets", "Показывать на главной": "Show on the home page",
  "Лучшие сделки": "Top deals", "Прибыльный крафт": "Profitable crafting", "Рассчитать крафт": "Calculate crafting",
  "Открыть график": "Open chart", "Торговый маршрут": "Trade route", "Открыть планировщик": "Open planner",
  "Открыть избранное": "Open favorites", "Настроить цель": "Set a goal", "Целевые цены": "Price alerts",
  "Открыть отслеживание": "Open price alerts", "Нет расчёта": "No calculation yet",
  "Нет данных о золоте": "No gold data",
  "Свежесть:": "Freshness:", "Спрос:": "Demand:", "Штраф:": "Penalty:",
  "Объём продаж не проверен": "Sales volume unchecked", "Оценка по данным рынка": "Market data score",
  // ---- шапка, вкладки, общее
  "Торговый сканер Albion": "Albion Trade Scanner", "Торговый сканер": "Trade Scanner",
  "Сделки": "Deals", "Цены": "Prices", "Рейс": "Trip", "Крафт": "Craft", "Аналитика": "Analytics", "Мой рынок": "My market",
  "Помощь": "Help", "Как пользоваться": "How to use", "Европа": "Europe", "Америка": "America", "Азия": "Asia", "Сервер": "Server",
  "Прем": "Premium", "Без према": "No premium", "Сменить тему": "Toggle theme", "Поиск": "Search", "Поиск (Ctrl+K)": "Search (Ctrl+K)",
  "📲 Установить": "📲 Install", "Цена 1 золота в серебре": "Price of 1 gold in silver",
  "Премиум включён: налог 4%. Нажми, чтобы считать без према (8%)": "Premium on: 4% tax. Click to calculate without premium (8%)",
  "Без према: налог 8%. Нажми, чтобы считать с премом (4%)": "No premium: 8% tax. Click to calculate with premium (4%)",
  "Фанатский проект. Не связан с Sandbox Interactive. Данные — Albion Online Data Project. Сайт ничего не делает в игре.":
    "Fan project. Not affiliated with Sandbox Interactive. Data — Albion Online Data Project. The site does nothing in the game.",
  "💬 Написать отзыв": "💬 Send feedback", "❤️ Поддержать проект": "❤️ Support the project",
  "Предмет, игрок, гильдия или раздел…": "Item, player, guild or section…", "↑↓ — выбрать · Enter — открыть · Esc — закрыть": "↑↓ — select · Enter — open · Esc — close",
  "раздел": "section", "предмет": "item", "игрок": "player", "гильдия": "guild",
  // ---- города, качество, категории
  "Чёрный рынок": "Black Market",
  "Обычное": "Normal", "Хорошее": "Good", "Выдающееся": "Outstanding", "Превосходное": "Excellent", "Шедевр": "Masterpiece",
  "Оружие": "Weapons", "Броня": "Armor", "Сумки и плащи": "Bags & capes", "Ресурсы": "Resources", "Артефакты": "Artifacts",
  "Маунты": "Mounts", "Зелья и еда": "Potions & food", "Вторая рука": "Off-hand", "Рефайн": "Refining",
  "Инструменты и снаряжение сборщика": "Tools & gatherer gear", "Голова": "Head", "Обувь": "Shoes", "Плащ": "Cape", "Сумка": "Bag",
  "Маунт": "Mount", "Зелье": "Potion", "Еда": "Food",
  "Пн": "Mon", "Вт": "Tue", "Ср": "Wed", "Чт": "Thu", "Пт": "Fri", "Сб": "Sat", "Вс": "Sun",
  // ---- сделки
  "Выгодные сделки": "Profitable deals", "Купи дешевле в одном городе — продай дороже в другом или на Чёрном рынке. Налоги уже учтены.":
    "Buy cheaper in one city — sell higher in another or on the Black Market. Taxes included.",
  "Сканировать рынок": "Scan market", "Сканирую…": "Scanning…", "Автообновление каждые": "Auto-refresh every", "мин": "min",
  "⚡ Живой режим": "⚡ Live mode", "Раз в минуту перепроверяет цены у предметов, где есть сделки, и сразу показывает новые":
    "Rechecks prices of items with deals every minute and shows new ones right away",
  "🔔 Включить уведомления": "🔔 Enable notifications", "🔔 Уведомления включены": "🔔 Notifications on",
  "Настройки поиска": "Search settings", "Категории": "Categories", "Тир": "Tier", "Зачарование": "Enchantment", "Качество": "Quality",
  "Где покупать": "Where to buy", "Где продавать": "Where to sell", "Способ продажи": "How to sell",
  "Мин. прибыль со штуки": "Min. profit per item", "Мин. доходность, %": "Min. ROI, %", "Макс. цена покупки (0 — любая)": "Max. buy price (0 — any)",
  "Не старше, часов": "Not older than, hours", "Мин. продаж в день": "Min. sales per day", "Отсекать доходность выше, %": "Hide ROI above, %",
  "Маршрут": "Route", "Только безопасные маршруты": "Safe routes only", "Сразу в заказ": "Instant to buy order", "Своим лотом": "Own listing",
  "Быстрые фильтры": "Quick filters", "Все": "All", "Без риска": "No risk", "Продать сразу": "Sell instantly", "Надёжные": "Reliable",
  "Свежие (до 1 ч)": "Fresh (< 1 h)", "Обе цены обновлялись не больше часа назад": "Both prices updated within the last hour",
  "Продаётся от 3 штук в день и без подозрительных цен": "Sells 3+ per day, no suspicious prices",
  "Результаты сканирования": "Scan results",
  "Статистика использования сканера": "Scanner usage statistics",
  "Сайт считает этапы «Сделки», «Сканирование», «Результат» и «Закупка». Передаётся только этап и дата UTC, без ID, предметов и котировок. На сервере хранятся дневные итоги.":
    "We count opening Deals, scanning, finding a deal and adding it to the shopping list. Only the stage and UTC date are sent, with no IDs, items or quotes. Only daily totals are kept on the server.",
  "Не учитывать мои действия в статистике сканера": "Exclude my actions from scanner statistics",
  "Поиск по названию…": "Search by name…", "Предмет": "Item", "Купить": "Buy", "Продать": "Sell", "Прибыль": "Profit", "Данные": "Data",
  "Продаж/день": "Sales/day", "Сколько штук в день продаётся в городе продажи (среднее за 7 дней)": "Items sold per day in the selling city (7-day average)",
  "Нажми «Сканировать рынок» — через полминуты здесь появятся сделки.": "Press «Scan market» — deals will appear here in half a minute.",
  "Нажми": "Press", "«Сканировать рынок»": "«Scan market»", "— через полминуты здесь появятся сделки.": "— deals will appear here in half a minute.",
  "Показать ещё": "Show more", "Найдено": "Found", "сделок (показано": "deals (showing", ") · обновлено в": ") · updated at", "Обновлено в": "Updated at",
  "По этому фильтру сделок нет.": "No deals for this filter.",
  "Подходящих сделок не нашлось. Попробуй снизить мин. прибыль или увеличить «Не старше, часов».": "No matching deals. Try lowering min. profit or raising «Not older than, hours».",
  "сразу в заказ": "instant to order", "своим лотом": "own listing", "новая": "new", "⚠️ опасный путь": "⚠️ dangerous route",
  "без према": "no premium", "с премом": "with premium",
  "Цена продажи в": "Sell price is", "раза выше средней за неделю (": "times the weekly average (", ") — по такой цене могут не купить": ") — may not sell at this price",
  "Продаётся реже раза в день — можно долго ждать покупателя": "Sells less than once a day — may wait long for a buyer",
  "Подозрительно дешёвый лот — его могли уже купить": "Suspiciously cheap listing — may already be bought",
  "🔄 Хочешь цены свежее?": "🔄 Want fresher prices?", "Цены собирают сами игроки. Поставь бесплатный": "Prices are collected by players. Install the free",
  "клиент Albion Data": "Albion Data client", ", запускай вместе с игрой и открывай рынки — цены этих городов обновятся для всех через пару минут.":
    ", run it with the game and open markets — prices of those cities update for everyone in a couple of minutes.",
  "Подробнее": "More", "Скрыть подсказку": "Hide tip", "Скрыть": "Hide",
  "Свежесть цен по городам": "Price freshness by city", "Когда цены в городе последний раз обновлялись. Город с устаревшими ценами — зайди туда с клиентом Albion Data и открой рынок.":
    "When city prices were last updated. For a city with stale prices — go there with the Albion Data client and open the market.",
  "Город": "City", "Обычный возраст цен": "Typical price age", "Свежее 1 ч": "Fresher than 1 h", "Последнее обновление": "Last update", "Состояние": "Status",
  "🟢 свежо": "🟢 fresh", "🟡 так себе": "🟡 so-so", "🔴 устарело": "🔴 stale", "· устарели:": "· stale:", "· цены в норме": "· prices OK",
  "нет данных": "no data", "Загружено": "Loaded", "из": "of", "предметов": "items", "Проверяю объёмы продаж…": "Checking sales volume…",
  "· через": "· in", "· обновляю…": "· updating…", "· новых нет": "· nothing new", "· нет связи, повторю": "· no connection, will retry",
  // ---- цены
  "Цены предмета": "Item prices", "Начни вводить название. Можно указать тир: «сумка 6.1», «палаш t5».": "Start typing a name. You can add a tier: «bag 6.1», «broadsword t5».",
  "Например: кошель интуиции 8.1": "E.g.: satchel of insight 8.1", "☆ В избранное": "☆ Add to favorites", "★ В избранном": "★ In favorites", "🔗 Ссылка": "🔗 Link",
  "Продают от": "Sold from", "Скупают до": "Bought up to", "Средняя цена продажи по городам": "Average sell price by city",
  "7 дней": "7 days", "30 дней": "30 days", "Показать данные таблицей": "Show data as a table", "Дата": "Date", "Загружаю цены…": "Loading prices…",
  "Нет данных о ценах на этот предмет.": "No price data for this item.", "назад": "ago", "Не удалось загрузить цены:": "Failed to load prices:",
  // ---- рейс
  "Планировщик рейса": "Trip planner", "Скажи, откуда и куда едешь, сколько денег и сколько унесёт маунт, — получишь готовый список закупки.":
    "Tell where you go, your budget and how much your mount carries — get a ready shopping list.",
  "🔍 Лучшие маршруты": "🔍 Best routes", "Собрать рейс": "Build trip", "Маршрут и груз": "Route and cargo", "Откуда": "From", "Куда": "To",
  "Поменять местами": "Swap", "Бюджет, серебро": "Budget, silver", "Грузоподъёмность, кг": "Carry capacity, kg", "За сколько дней готов продать": "Days you can wait to sell",
  "Не больше % бюджета на одну позицию": "Max % of budget per item", "Как покупаю": "How I buy", "Выкупаю лоты (сразу)": "Buy listings (instant)",
  "Ставлю заказ на покупку (дешевле, но ждать)": "Place a buy order (cheaper, but wait)", "Учёт": "Tracking",
  "Учитывать то, что уже везу (из «Моих сделок»)": "Account for what I'm already carrying (from «My trades»)", "Что возить": "What to carry",
  "Лимит груза": "Cargo limit", "Учитывать грузоподъёмность": "Apply carrying capacity", "Расходы на рейс, серебро": "Trip expenses, silver",
  "Уточнить вес предмета": "Set actual item weight", "Предмет рейса": "Trip item", "Вес одной штуки, кг": "Weight per unit, kg",
  "Сохранить вес": "Save weight", "Если поле пустое, используется справочный вес, когда он есть.": "Leave blank to use reference weight when available.",
  "Введи свободный вес из игры с учётом маунта и снаряжения. Расходы на рейс вычитаются один раз и резервируются из бюджета; риск потери груза не учтён.":
    "Enter free carrying capacity from the game with your mount and gear. Trip expenses are deducted once and reserved from the budget; cargo loss risk is not included.",
  "Вес": "Weight", "Купил": "Bought", "Сколько купил · записать · убрать": "How many bought · record · remove", "купил": "bought",
  "Выбери маршрут и нажми": "Pick a route and press", "«Собрать рейс»": "«Build trip»", "или": "or", "«🔍 Лучшие маршруты»": "«🔍 Best routes»",
  "🔄 Перепроверить цены": "🔄 Recheck prices", "Подтянуть свежие цены только по позициям этого рейса": "Fetch fresh prices only for this trip's items",
  "Отметить всё купленным": "Mark all bought", "Вернуть убранные (": "Restore removed (", "🔗 Поделиться рейсом": "🔗 Share trip",
  "Отмечай «купил» прямо во время закупки — позиция запишется в «Мои сделки». ✕ — убрать позицию, подберётся замена.":
    "Tick «bought» while shopping — the item is recorded in «My trades». ✕ — remove item, a replacement is picked.",
  "↩️ Что везти обратно из города": "↩️ What to bring back from", "Убрать из рейса — подберётся замена": "Remove from trip — a replacement is picked",
  "Потратишь": "You'll spend", "Чистая прибыль": "Net profit", "Доходность": "ROI", "Серебро в час ≈": "Silver per hour ≈", "в пути": "travel",
  "Вес груза": "Cargo weight", "Куплено": "Bought", "⚠️ Опасный маршрут": "⚠️ Dangerous route", "Рискуешь грузом на": "Cargo at risk:",
  "выгодных сделок": "profitable deals", ": выгодных сделок": ": profitable deals", ", в рейс взято": ", taken into trip",
  ". Количество ограничено спросом и долей бюджета (до": ". Quantity limited by demand and budget share (up to", "% на позицию).": "% per item).",
  "🔍 Лучшие маршруты сейчас": "🔍 Best routes now", "Больше прибыль": "More profit", "Больше в час": "More per hour", "Для бюджета": "For a budget of",
  "кг. Время в пути примерное (+10 мин на закупку и продажу) — поправь его под свой маунт в итогах рейса.": "kg. Travel time is approximate (+10 min for buying and selling) — adjust it for your mount in the trip summary.",
  "поз. · ~": "items · ~", "/час": "/hour", "Выгодных маршрутов не нашлось. Попробуй другие категории или увеличь бюджет.": "No profitable routes. Try other categories or a bigger budget.",
  "Отсюда сейчас нечего выгодно везти — попробуй другие категории или вернись пустым.": "Nothing profitable to carry from here now — try other categories or return empty.",
  "Выгодных сделок на этом маршруте сейчас нет. Нажми «🔍 Лучшие маршруты» — сайт подскажет, куда ехать.": "No profitable deals on this route now. Press «🔍 Best routes» — the site will suggest where to go.",
  "Под этот бюджет и вес ничего не подошло. Увеличь бюджет, грузоподъёмность или долю на одну позицию.": "Nothing fits this budget and weight. Increase budget, capacity or share per item.",
  "Выбери разные города.": "Pick different cities.", "🔄 Цены перепроверены": "🔄 Prices rechecked", "Все позиции на месте.": "All items are still there.",
  "Пропали:": "Gone:", "— их раскупили или цена изменилась, вместо них подобраны другие.": "— sold out or price changed, replaced with others.",
  "✓ цена та же": "✓ same price", "покупка": "buy", "продажа": "sell", "🆕 новая позиция": "🆕 new item", "уже везёшь": "already carrying", "(заказом)": "(by order)",
  "Загружаю цены всех городов…": "Loading prices of all cities…", "Проверяю спрос…": "Checking demand…", "Считаю…": "Calculating…", "Ищу…": "Searching…", "Проверяю…": "Checking…",
  // ---- крафт и производство
  "Производство": "Production", "Крафт, зачарование, трансмутация и ферма: что выгодно делать прямо сейчас. Налоги и возврат ресурсов учтены.":
    "Crafting, enchanting, transmutation and farming: what's profitable right now. Taxes and resource return included.",
  "⚒️ Крафт": "⚒️ Craft", "✨ Зачарование": "✨ Enchanting", "🔁 Трансмутация": "🔁 Transmutation", "🌾 Ферма": "🌾 Farm", "📒 Журналы": "📒 Journals",
  "Посчитать": "Calculate", "«Посчитать»": "«Calculate»", "Настройки крафта": "Craft settings", "Что крафтим": "What we craft",
  "Где покупать ресурсы": "Where to buy resources", "Как покупать ресурсы": "How to buy resources", "Сразу с рынка": "Instantly from market",
  "Через заказ на покупку (дешевле, но ждать)": "Via buy order (cheaper, but wait)", "Где крафтить": "Where to craft", "Как продавать": "How to sell",
  "Налог станции (за 100 питания)": "Station fee (per 100 nutrition)", "Бонус дня на производство": "Daily production bonus", "Нет": "None",
  "Скидка на фокус от специализации, %": "Focus discount from specialization, %", "Цены не старше, часов": "Prices not older than, hours",
  "Условия": "Conditions", "Использую фокус": "Using focus", "Скрывать завышенные цены": "Hide inflated prices", "Рефайню ресурсы сам из сырья": "I refine resources myself from raw",
  "Если отрефайнить ресурс из сырья самому дешевле, чем купить готовый — считаем свою себестоимость": "If refining from raw is cheaper than buying — use your own cost",
  "Возврат ресурсов сейчас:": "Resource return now:", ". Артефакты, руны и прочие особые ресурсы не возвращаются.": ". Artifacts, runes and other special resources are not returned.",
  "в городе с бонусом": "in a bonus city", ": крафт": ": crafting", "% с бонусом /": "% with bonus /", "% без, рефайн": "% without, refining", "% с бонусом": "% with bonus",
  "(бонус только для его специализации)": "(bonus only for its specialization)", "в городе": "in",
  "В городе с бонусом для каждого предмета": "In the bonus city for each item", "В городе с бонусом": "In the bonus city",
  "Сортировка": "Sorting", "Больше %": "Higher %", "Серебро за фокус": "Silver per focus", "Ходовые": "Fast-selling",
  "Себестоимость": "Cost", "Продажа": "Sale", "Серебро/фокус": "Silver/focus", "Сколько серебра экономит 1 очко фокуса": "How much silver 1 focus point saves",
  "Выбери, что крафтишь, и нажми": "Choose what you craft and press", "Посчитано": "Calculated", "рецептов, прибыльных:": "recipes, profitable:",
  ": \"\"}. Цены — для обычного качества.": "", "Цены — для обычного качества.": "Prices — for normal quality.", "ресурсы:": "resources:", "рефайн сам": "refine yourself",
  "бонус:": "bonus:", "без бонуса": "no bonus", "цена выше обычной": "price above usual",
  "Прибыльного крафта с такими настройками не нашлось. Попробуй включить фокус, бонус города или увеличить срок свежести цен.": "No profitable crafting with these settings. Try focus, a city bonus or a longer price freshness.",
  "Подробный расчёт": "Detailed calculation", "Выбери предмет — подставятся текущие цены. Любую цену можно поправить вручную.": "Pick an item — current prices will be filled in. You can edit any price.",
  "Например: палаш 5.1 или сосновые брусья": "E.g.: broadsword 5.1 or pine planks", "Сколько крафтов": "Crafts",
  "🛒 Ресурсы покупаю в": "🛒 Buy resources in", "⚒️ Крафчу в": "⚒️ Craft in", "💰 Продаю в": "💰 Sell in", "Как продаю": "How I sell", "Фокус": "Focus",
  "Без фокуса": "No focus", "С фокусом": "With focus", "Покупаю готовые": "Buy ready-made", "Рефайню сам, если дешевле": "Refine myself if cheaper",
  "Ресурс": "Resource", "Нужно": "Needed", "Вернётся ≈": "Returned ≈", "Цена за шт.": "Price each", "Сумма": "Total", "не возвращается": "not returned",
  "нет цены — впиши": "no price — enter it", "Цена продажи за шт.": "Sell price each", "Бонус крафта:": "Craft bonus:", "Без городского бонуса": "No city bonus",
  "· ✅ бонус учтён": "· ✅ bonus applied", "· ❌ ты крафтишь не там — бонуса нет": "· ❌ wrong city — no bonus", "· за один крафт получаешь": "· one craft gives",
  "Вернётся (": "Returned (", "Налог станции": "Station fee", "Выручка (": "Revenue (", "Прибыль с премом": "Profit with premium", "Прибыль без према": "Profit without premium",
  "Без према было бы": "Without premium would be", "С премом было бы": "With premium would be", "Нужно фокуса": "Focus needed", "Фокус (если включить)": "Focus (if enabled)",
  "Серебро за 1 фокус": "Silver per 1 focus", "⚠️ Для некоторых позиций нет свежей цены — впиши её вручную.": "⚠️ Some items have no fresh price — enter it manually.",
  "Выбери, что крафтим, тир и зачарование.": "Choose what to craft, tier and enchantment.",
  // ---- зачарование, трансмутация, ферма, журналы
  "Выгодное зачарование": "Profitable enchanting", "Найти выгодное зачарование": "Find profitable enchanting",
  "Купить вещь (.0, .1 или .2), докупить руны, души или реликвии, зачаровать и продать дороже. Сайт перебирает все пути, например .0 → .2, и показывает лучший.":
    "Buy an item (.0, .1 or .2), buy runes, souls or relics, enchant and sell higher. The site tries every path, e.g. .0 → .2, and shows the best.",
  "Что зачаровываем": "What we enchant", "Материалы": "Materials", "Выбери категории и нажми «Найти выгодное зачарование».": "Pick categories and press «Find profitable enchanting».",
  "Проверено": "Checked", "предметов, выгодных вариантов:": "items, profitable options:", "Выгодного зачарования сейчас не нашлось. Попробуй другие тиры или категории.": "No profitable enchanting now. Try other tiers or categories.",
  "руны": "runes", "души": "souls", "реликвии": "relics", "авал. осколки": "aval. shards",
  "Трансмутация ресурсов": "Resource transmutation", "Посчитать трансмутацию": "Calculate transmutation",
  "Поднять тир или зачарование сырья за серебро. «Прибыль» — если продать результат, «Экономия» — насколько дешевле, чем купить готовый ресурс (полезно для своего крафта). Стоимость в серебре — из файлов игры, в игре она может немного отличаться.":
    "Raise raw resource tier or enchantment for silver. «Profit» — if you sell the result, «Savings» — how much cheaper than buying the resource (useful for your crafting). Silver cost is from game files and may differ slightly in game.",
  "Получаем": "Result", "Исходник": "Source", "Серебро": "Silver", "Итого": "Total", "Экономия": "Savings", "Нажми «Посчитать трансмутацию».": "Press «Calculate transmutation».",
  "трансмутаций: выгодно продать —": "transmutations: profitable to sell —", ", дешевле, чем купить готовый ресурс, —": ", cheaper than buying the resource —", "чем купить за": "than buying for",
  "Ферма и животные": "Farm and animals", "Посчитать ферму": "Calculate farm",
  "Урожай и шансы — из файлов игры. Если твой реальный урожай больше (например, с премом), поставь множитель — проверь по своему последнему сбору.":
    "Yields and chances are from game files. If your real yield is higher (e.g. with premium), set a multiplier — check against your last harvest.",
  "Где покупать семена и корм": "Where to buy seeds and feed", "Где продавать урожай": "Where to sell produce", "Множитель урожая": "Yield multiplier",
  "Поливаю / кормлю с фокусом": "Water / feed with focus", "🌱 Огород и травы": "🌱 Crops and herbs", "Культура": "Crop", "Семя": "Seed", "Урожай с семени": "Yield per seed",
  "Возврат семени": "Seed return", "С семени": "Per seed", "С участка (9)": "Per plot (9)", "🐄 Животные": "🐄 Animals", "Животное": "Animal", "Детёныш": "Baby",
  "Корм на рост": "Feed to grow", "Взрослый": "Adult", "Вырастить и продать": "Raise and sell", "Продукция в день": "Products per day", "растёт": "grows", "потомство": "offspring",
  "Цены продажи — после налога рынка. Возврат семени и потомство": "Sell prices — after market tax. Seed return and offspring", "без фокуса": "without focus", "с фокусом": "with focus",
  "Журналы и работники": "Journals and laborers", "Посчитать журналы": "Calculate journals",
  "Пустой журнал заполняется славой, пока ты собираешь, крафтишь или воюешь. Его можно продать полным — или отдать работнику на острове, и он принесёт ресурсы. «Работник вернёт» — по базовому количеству из файлов игры (при полном настроении работника; реальное зависит от мебели и уровня).":
    "An empty journal fills with fame while you gather, craft or fight. Sell it full — or give it to a laborer on your island to bring resources. «Laborer returns» — base amount from game files (at full happiness; real amount depends on furniture and level).",
  "Журнал": "Journal", "Пустой": "Empty", "Полный": "Full", "Заполнить и продать": "Fill and sell", "Серебро за 1000 славы": "Silver per 1000 fame",
  "Работник вернёт": "Laborer returns", "Купить полный → работнику": "Buy full → laborer", "славы": "fame",
  "Дровосек": "Lumberjack", "Каменотёс": "Stonecutter", "Рудокоп": "Prospector", "Охотник (шкуры)": "Hunter (hides)", "Сборщик волокна": "Cropper",
  "Кузнец": "Blacksmith", "Скорняк": "Fletcher", "Портной": "Imbuer", "Инструментальщик": "Tinker", "Наёмник": "Mercenary", "Рыбак": "Fisherman",
  // ---- аналитика
  "Аналитика рынка": "Market analytics", "Тренды, лучшее время для продажи, флиппинг в городе, скидки и дефицит.": "Trends, best time to sell, in-city flipping, discounts and shortages.",
  "📈 Тренды и время": "📈 Trends & timing", "🔄 Флиппинг в городе": "🔄 In-city flipping", "🏷️ Дёшево сейчас": "🏷️ Cheap now", "📦 Дефицит": "📦 Shortage",
  "Рынок города": "City market", "Загрузить рынок города": "Load city market", "Загружаю…": "Loading…", "Загружаю историю продаж…": "Loading sales history…",
  ": загружено": ": loaded", "Тренды цен": "Price trends", "Показать тренды": "Show trends", "Все города": "All cities",
  "Выбери категории и нажми «Показать тренды». Ресурсы считаются быстрее всего.": "Pick categories and press «Show trends». Resources are fastest.",
  "📈 Дорожают": "📈 Rising", "📉 Дешевеют": "📉 Falling", "14 дней": "14 days", "Цена": "Price", "За неделю": "This week", "было": "was",
  "Средняя цена продаж за последние 7 дней против предыдущих 7 дней ·": "Average sale price of the last 7 days vs the previous 7 days ·",
  "все королевские города, Caerleon и Brecilien": "all royal cities, Caerleon and Brecilien", "· проверено": "· checked", "ходовых предметов.": "fast-selling items.",
  "Нет предметов с заметным изменением.": "No items with a notable change.", "Загружаю историю…": "Loading history…",
  "Лучшее время для продажи": "Best time to sell", "Когда предмет покупают чаще всего и когда он дороже. Время — по часам твоего компьютера.": "When an item is bought most and when it's pricier. Time is your computer's local time.",
  "Предмет, например: сумка 6.1": "Item, e.g.: bag 6.1", "Больше всего покупают": "Bought most at", "% продаж за 3 часа": "% of sales in 3 hours",
  "Самый активный день": "Most active day", "% продаж недели": "% of weekly sales", "Дороже всего продаётся": "Sells highest", "около": "around",
  "Средняя цена в активные часы": "Average price in active hours", "средняя за неделю": "weekly average", "Продажи по часам": "Sales by hour",
  "(твоё время, 7 дней)": "(your time, 7 days)", "Продажи по дням недели": "Sales by weekday", "(4 недели)": "(4 weeks)", "Час": "Hour", "Продано": "Sold",
  "Средняя цена": "Average price", "По этому предмету почти нет продаж — данных недостаточно.": "Almost no sales of this item — not enough data.",
  "Ставишь заказ на покупку на 1 серебро дороже лучшего, а купленное выставляешь своим лотом на 1 дешевле лучшего — никуда ехать не нужно. Учтены 2,5% за заказ и за лот и налог рынка. «В день» — если перехватить примерно 20% дневных продаж (не больше 500 шт.). Нужен капитал на заказы.":
    "Place a buy order 1 silver above the best, then list what you bought 1 below the best — no travel needed. Includes 2.5% for the order and the listing plus market tax. «Per day» — if you catch about 20% of daily sales (up to 500 pcs). Needs capital for orders.",
  "Заказ на покупку": "Buy order", "Свой лот": "Own listing", "С одной штуки": "Per item", "В день ≈": "Per day ≈", "лучший": "best", "шт. в день": "pcs per day",
  "Лоты, которые сейчас дешевле средней цены продаж за неделю на 15% и больше. Можно купить и перепродать, когда цена вернётся. Проверь в игре: дешёвый лот могли уже выкупить.":
    "Listings 15%+ below the weekly average sale price. Buy and resell when the price recovers. Check in game: a cheap listing may already be gone.",
  "Сейчас": "Now", "Средняя за неделю": "Weekly average", "Скидка": "Discount", "Если продать по средней": "If sold at average", "после налогов": "after taxes",
  "Вещи, которые хорошо продаются, но лотов сейчас нет или они заметно дороже обычного. Хорошие кандидаты, что скрафтить или привезти и выставить. Точного числа лотов данные не показывают — это оценка по ценам.":
    "Items that sell well but have no listings now or are much pricier than usual. Good candidates to craft or bring and list. Data doesn't show exact listing counts — this is a price-based estimate.",
  "Обычная цена": "Usual price", "Оборот в день": "Daily turnover", "лотов нет": "no listings", "цена устарела": "price is stale", "к обычной": "vs usual",
  "Выбери город и нажми «Загрузить рынок города».": "Pick a city and press «Load city market».",
  // ---- мой рынок
  "Избранные предметы и отслеживание цен. Хранится в этом браузере.": "Favorite items and price tracking. Stored in this browser.", "Обновить цены": "Refresh prices",
  "☁️ Синхронизация между устройствами": "☁️ Sync between devices", "⭐ Избранное": "⭐ Favorites", "Добавляй предметы звёздочкой на вкладке «Цены».": "Add items with the star on the «Prices» tab.",
  "Дешевле всего": "Cheapest", "Дороже всего скупают": "Highest buy order", "Пока пусто. Открой предмет на вкладке «Цены» и нажми «☆ В избранное».": "Empty for now. Open an item on «Prices» and press «☆ Add to favorites».",
  "🔔 Отслеживание цен": "🔔 Price alerts", "Сайт проверяет цены каждые 5 минут, пока вкладка открыта, и присылает уведомление.": "The site checks prices every 5 minutes while the tab is open and sends a notification.",
  "в любом городе": "in any city", "продают дешевле": "listed below", "скупают дороже": "buy order above", "Добавить": "Add", "Условие": "Condition",
  "Добавь предмет и цену — сайт сообщит, когда условие выполнится.": "Add an item and a price — the site will notify you when it's met.", "ждём": "waiting",
  "продают ≤": "listed ≤", "скупают ≥": "buy order ≥", "Выбери предмет из списка": "Pick an item from the list",
  "🪙 Курс золота": "🪙 Gold price", "Сейчас:": "Now:", "серебра за 1 золото · за сутки": "silver per 1 gold · 24h", "1 золото": "1 gold", "Нет данных о золоте": "No gold data",
  "👑 Окупается ли прем": "👑 Is premium worth it", "Прем, золото": "Premium, gold", "Твой оборот в месяц": "Your monthly turnover", "Прем на 30 дней": "Premium for 30 days",
  "золота ×": "gold ×", "Экономия на налоге": "Tax savings", "4% вместо 8% с оборота": "4% instead of 8% of turnover", "Окупается": "Pays off",
  "Не окупается налогом": "Doesn't pay off via tax", "окупается с оборота": "pays off from turnover of", "в месяц": "per month", "Нет данных о курсе золота.": "No gold price data.",
  "Считается только экономия на налоге рынка. Прем даёт и другое (быстрее фокус, больше урожай и т.д.) — это сверху. Цена в золоте — поправь, если в игре другая.":
    "Only market tax savings are counted. Premium gives more (faster focus, bigger yields, etc.) — that's extra. Adjust the gold price if it differs in game.",
  "🎯 Цель по серебру": "🎯 Silver goal", "Хочу": "Target", "Уже есть": "I have", "За дней": "In days", "Прибыль за рейс": "Profit per trip", "авто": "auto",
  "Пусто — возьмём лучший маршрут из «Рейса»": "Empty — use the best route from «Trip»", "Осталось заработать": "Left to earn", "В день": "Per day", "за": "in",
  "Рейсов нужно": "Trips needed", "Рейсов в день": "Trips per day", "по": "at", "за рейс": "per trip", "при ~": "at ~",
  "нажми «🔍 Лучшие маршруты» во вкладке «Рейс»": "press «🔍 Best routes» on the «Trip» tab",
  "📒 Мои сделки": "📒 My trades", "В пути": "In transit", "Проданные": "Sold", "Скопировать для Excel": "Copy for Excel",
  "Записывай покупки из «Рейса», а после продажи жми «Продал» — журнал посчитает реальную прибыль с налогами. Хранится в этом браузере.":
    "Record purchases from «Trip» and press «Sold» after selling — the log calculates real profit with taxes. Stored in this browser.",
  "Всего потрачено": "Total spent", "Сейчас в товаре": "Currently in goods", "Выручка с продаж": "Sales revenue", "уже за вычетом налогов": "after taxes",
  "Реальная прибыль": "Real profit", "по проданному": "on sold items", "Куплено": "Bought", "План продажи": "Sell plan", "Продал": "Sold", "Сколько": "How many",
  "По цене": "At price", "Записать продажу": "Record sale", "в пути": "in transit", "осталось": "left", "· ожидалось +": "· expected +", "Точно?": "Sure?",
  "Удалить запись": "Delete record", "Всё продано 🎉": "Everything sold 🎉", "Пока ничего не продано.": "Nothing sold yet.",
  "Пока пусто. Во вкладке «Рейс» нажми «＋» у позиции или «Записать весь рейс» — покупки появятся здесь.": "Empty for now. On «Trip» tick «bought» — purchases appear here.",
  "📊 Что реально работает": "📊 What actually works", "Маршрут": "Route", "Ожидалось": "Expected", "Совпало": "Matched", "Скопировано — вставь в Excel или Google Таблицы": "Copied — paste into Excel or Google Sheets",
  "налог": "tax", "— переключается кнопкой «Прем» вверху": "— switch with the «Premium» button at the top",
  "Журнал, избранное, настройки и слежка хранятся только в этом браузере. Включи синхронизацию — получишь код, введи его на телефоне или другом компьютере, и данные будут одинаковыми.":
    "Your log, favorites, settings and watch list are stored only in this browser. Enable sync — get a code, enter it on your phone or another computer, and the data will match.",
  "Включить синхронизацию": "Enable sync", "Уже есть код? XXXX-XXXX-…": "Have a code? XXXX-XXXX-…", "Подключить": "Connect",
  "Твой код синхронизации — он же пароль.": "Your sync code is also your password.", "Никому его не показывай": "Don't show it to anyone",
  ": с ним можно увидеть и изменить твой журнал.": ": with it, anyone can see and change your log.", "Показать": "Show", "Скопировать": "Copy",
  "Синхронизировать сейчас": "Sync now", "Отключить на этом устройстве": "Disconnect on this device", "✅ Сохранено в": "✅ Saved at", "✅ Синхронизировано в": "✅ Synced at",
  "⚠️ Не удалось сохранить:": "⚠️ Couldn't save:", "⚠️ Нет связи с хранилищем:": "⚠️ No connection to storage:", "Код слишком короткий": "Code too short", "✓ Скопировано": "✓ Copied",
  // ---- PvP
  "PvP и гильдия": "PvP & guild", "Игроки, гильдии, лента убийств, отчёты о битвах и расчёт регира со стоимостью снаряжения.": "Players, guilds, kill feed, battle reports and regear with gear value.",
  "🏆 Топ недели": "🏆 Top of the week", "👁 Слежка": "👁 Watch", "🔥 Билды": "🔥 Builds", "🧰 Стоимость билда": "🧰 Build cost", "🏦 Банк гильдии": "🏦 Guild bank",
  "Подключение к API игры": "Game API connection", "Сохранить": "Save", "✅ Прокси работает": "✅ Proxy works", "❌ Не отвечает:": "❌ No response:", ". Проверь адрес.": ". Check the address.",
  "Официальный API игры не разрешает запросы прямо из браузера, поэтому нужен бесплатный мини-прокси на Cloudflare — настраивается за 5 минут, инструкция в файле":
    "The official game API doesn't allow requests from the browser, so a free mini proxy on Cloudflare is needed — 5-minute setup, instructions in",
  "Ник игрока или название гильдии": "Player name or guild name", "Найти": "Search", "Игроки": "Players", "Гильдии": "Guilds", "без гильдии": "no guild", "Ничего не найдено.": "Nothing found.",
  "Найди игрока или гильдию через поиск выше. Открой свою гильдию и нажми «☆ Сделать моей гильдией» — она будет открываться сразу.":
    "Find a player or guild using the search above. Open your guild and press «☆ Make it my guild» — it will open right away.",
  "Загружаю…": "Loading…", "Не удалось загрузить:": "Failed to load:", "Проверь адрес прокси. API игры иногда отвечает медленно — попробуй ещё раз.": "Check the proxy address. The game API is sometimes slow — try again.",
  "Слава за убийства": "Kill fame", "Слава за смерти": "Death fame", "Соотношение": "Ratio", "Сбор": "Gathering", "Последние бои": "Recent fights",
  "Убийства": "Kills", "Смерти": "Deaths", "Уничтожено снаряжения врагов:": "Enemy gear destroyed:", "· потеряно своего:": "· own lost:", "(по последним": "(last",
  "убийствам и": "kills and", "смертям)": "deaths)", "Время": "Time", "Кто кого": "Who killed whom", "Снаряжение жертвы": "Victim's gear", "Стоимость": "Value",
  "не всё оценено": "not fully valued", "Пусто.": "Empty.", "Оцениваю снаряжение…": "Valuing gear…",
  "Основатель:": "Founder:", "· основана": "· founded", "★ Моя гильдия": "★ My guild", "☆ Сделать моей гильдией": "☆ Make it my guild", "Участников": "Members",
  "Битв за неделю": "Battles this week", "⚔️ Лента гильдии": "⚔️ Guild feed", "📜 Битвы за неделю": "📜 Battles this week", "Когда": "When", "Игроков": "Players",
  "Наши ⚔️/💀": "Ours ⚔️/💀", "За неделю битв нет.": "No battles this week.", "👥 Участники": "👥 Members", "Игрок": "Player", "Слава PvP": "PvP fame", "Соотн.": "Ratio",
  "🏆 Топы гильдии": "🏆 Guild leaderboards", "Период": "Period", "За всё время": "All time", "Участие": "Assists", "Слава ≈": "Fame ≈", "Урон": "Damage", "Лечение": "Healing",
  "Рыбалка": "Fishing", "Считаю статистику за неделю…": "Calculating weekly stats…", "лучшее:": "best:", "Пока пусто.": "Empty for now.",
  "По килборду за 7 дней (до ~1000 последних событий). Слава ≈ — доля славы за убийства, в которых игрок участвовал.": "From the killboard for 7 days (up to ~1000 latest events). Fame ≈ — share of kill fame the player took part in.",
  "Только игроки со славой в PvP от 1 млн.": "Only players with 1M+ PvP fame.", "За всё время игры.": "All time.",
  "🕒 Когда гильдия воюет": "🕒 When the guild fights", "Убийства и смерти за 7 дней по дням недели и часам (твоё время).": "Kills and deaths over 7 days by weekday and hour (your time).",
  "меньше": "less", "больше": "more", "Пик:": "Peak:", "За неделю боёв нет.": "No fights this week.", "бой": "fight", "боёв": "fights",
  "⚖️ Сравнить": "⚖️ Compare", "С какой гильдией сравнить?": "Compare with which guild?", "Гильдия не найдена": "Guild not found", "против": "vs",
  "Зелёным — у кого лучше. Неделя — по килборду за 7 дней.": "Green — whoever is better. Week — from the killboard for 7 days.",
  "Активных в PvP за неделю": "Active in PvP this week", "Убийств за неделю": "Kills this week", "Смертей за неделю": "Deaths this week",
  "Слава за убийства (всего)": "Kill fame (total)", "Слава за смерти (всего)": "Death fame (total)", "Соотношение убийств/смертей": "Kill/death ratio",
  "Средняя слава PvP на участника": "Average PvP fame per member", "Лучшие бойцы": "Top fighters", "Собираю статистику обеих гильдий…": "Gathering stats for both guilds…",
  "👁 Следить": "👁 Watch", "👁 Слежу": "👁 Watching", "Проверить сейчас": "Check now", "Последние события": "Recent events", "За кем": "Watching",
  "Сайт проверяет килборд каждые 2 минуты, пока он открыт, и присылает уведомление, когда игрок или гильдия из списка кого-то убивает или погибает.":
    "The site checks the killboard every 2 minutes while open and notifies you when a watched player or guild kills or dies.",
  "Список пуст. Открой игрока или гильдию и нажми «👁 Следить».": "The list is empty. Open a player or guild and press «👁 Watch».",
  "Новых событий пока нет. Показываются бои не старше суток.": "No new events yet. Fights up to 24h old are shown.",
  "🏆 Топ недели на сервере": "🏆 Server top of the week", "Самые крупные убийства и битвы за 7 дней": "Biggest kills and battles in 7 days",
  "💥 Самые крупные убийства": "💥 Biggest kills", "⚔️ Крупнейшие битвы": "⚔️ Biggest battles", "Убийств": "Kills", "Слава": "Fame",
  "⚔️ Битва": "⚔️ Battle", "Битва": "Battle", "· игроков:": "· players:", "· убийств:": "· kills:", "· слава:": "· fame:", "На сайте игры ↗": "On the game site ↗",
  "Лучшие игроки": "Top players", "Без гильдии": "No guild", "🛡️ Регир": "🛡️ Regear",
  "Сколько стоило снаряжение, потерянное участниками гильдии в этой битве. Цены — по текущему рынку.": "Value of gear lost by guild members in this battle. Prices — current market.",
  "Загружаю смерти и оцениваю снаряжение…": "Loading deaths and valuing gear…", "Итого к региру": "Regear total", "В среднем": "Average", "Снаряжение": "Gear",
  "убил": "killed by", "⬇ Скачать таблицу (CSV для Excel)": "⬇ Download table (CSV for Excel)", "🏦 В очередь регира": "🏦 Add to regear queue",
  "У этой гильдии нет смертей в битве.": "This guild has no deaths in the battle.",
  "🔥 Популярные билды": "🔥 Popular builds", "Собираю снаряжение лучших бойцов…": "Collecting gear of top fighters…", "Что носят убийцы в последних": "What killers wear in the last",
  "боях на сервере, включая самые крупные убийства недели.": "fights on the server, including the biggest kills of the week.", "🧰 Свой билд": "🧰 Your build",
  "Комплекты": "Sets", "Посчитать стоимость": "Calculate cost", "Повторяющихся комплектов пока мало.": "Few repeating sets so far.", "убийств": "kills",
  "Собери комплект — сайт покажет его цену, где дешевле каждая вещь и сколько выйдет, если брать всё в одном городе.": "Build a set — the site shows its cost, where each item is cheapest and the total if bought in one city.",
  "Начни вводить…": "Start typing…", "Комплект, если брать где дешевле": "Set, buying where cheapest", "Всё в одном городе": "All in one city", "Слот": "Slot", "Вещь": "Item",
  "нет свежей цены": "no fresh price", "По городам:": "By city:", "Выбери хотя бы одну вещь. Можно открыть билд из «🔥 Популярные билды».": "Pick at least one item. You can open a build from «🔥 Popular builds».",
  "Общая для гильдии очередь регира и учёт казны. Участники видят всё по ссылке, менять могут только офицеры с ключом.": "Shared guild regear queue and treasury. Members see everything via a link; only officers with the key can edit.",
  "Название гильдии": "Guild name", "Создать банк": "Create bank", "Открываю банк гильдии…": "Opening guild bank…", "· офицер": "· officer",
  "Ты офицер — можешь менять данные.": "You're an officer — you can edit.", "Режим просмотра. Менять могут офицеры.": "View mode. Officers can edit.",
  "🔗 Ссылка для участников": "🔗 Members link", "🔑 Ссылка для офицеров": "🔑 Officers link", "Обновить": "Refresh", "Казна": "Treasury", "Ждут регира": "Awaiting regear",
  "заявок": "requests", "Выдано регира": "Regear paid", "🛡️ Очередь регира": "🛡️ Regear queue", "За что (битва, ссылка)": "For what (battle, link)",
  "За что": "For", "Статус": "Status", "✅ выдано": "✅ paid", "⏳ ждёт": "⏳ waiting", "Выдать": "Pay", "Удалить": "Delete",
  "Очередь пуста. Офицер может добавить заявку вручную или из расчёта регира битвы («🏦 В очередь регира»).": "The queue is empty. An officer can add a request manually or from a battle regear («🏦 Add to regear queue»).",
  "💰 Казна": "💰 Treasury", "Пополнение": "Deposit", "Расход": "Expense", "Кто": "Who", "Комментарий": "Comment", "Записать": "Record", "Записей пока нет.": "No records yet.",
  "Регир": "Regear", "Сначала создай банк гильдии (PvP → 🏦 Банк) или открой ссылку офицера.": "Create a guild bank first (PvP → 🏦 Bank) or open an officer link.",
  "Не удалось открыть банк:": "Couldn't open the bank:", "Проверь ссылку. На сайте не на Cloudflare банк гильдии недоступен.": "Check the link. The guild bank isn't available when the site isn't hosted on Cloudflare.",
  "Другой офицер только что изменил банк — данные обновлены, повтори действие.": "Another officer just changed the bank — data refreshed, please repeat.",
  // ---- помощь и отзывы
  "1. Найди сделку": "1. Find a deal", "2. Проверь в игре": "2. Check in game", "3. Отвези и продай": "3. Haul and sell",
  "Выбери сервер вверху, нажми «Сканировать рынок». Сайт сравнит цены во всех городах и покажет, где выгодно купить и куда отвезти.": "Pick a server at the top and press «Scan market». The site compares prices in all cities and shows where to buy and where to haul.",
  "Цены присылают сами игроки, поэтому они бывают устаревшими. Колонка «Данные» показывает, сколько назад цена обновлялась. Перед покупкой проверь её на рынке.": "Prices are sent by players, so they can be stale. The «Data» column shows how long ago a price was updated. Check it on the market before buying.",
  "Продать сразу": "Sell instantly", "— продаёшь в чужой заказ на покупку, деньги сразу, налог 4% (8% без премиума).": "— you sell into someone's buy order, money right away, 4% tax (8% without premium).",
  "— выставляешь на продажу чуть дешевле всех: выходит дороже, но ждать покупателя и платишь ещё 2.5% за лот.": "— you list slightly cheaper than everyone: more silver, but you wait for a buyer and pay another 2.5% for the listing.",
  "⚠️ Опасные маршруты": "⚠️ Dangerous routes", "Caerleon и Чёрный рынок окружены красной зоной, в Brecilien ведут туманы. Там тебя могут убить и забрать весь груз. Не вози больше, чем готов потерять.":
    "Caerleon and the Black Market are surrounded by red zones, Brecilien is reached through the Mists. You can be killed there and lose your whole cargo. Don't carry more than you can afford to lose.",
  "🔔 Уведомления": "🔔 Notifications", "Включи автообновление и уведомления — сайт сам будет сканировать рынок и сообщит, когда появится новая выгодная сделка. Вкладка должна оставаться открытой.":
    "Enable auto-refresh and notifications — the site will scan the market and tell you about new profitable deals. Keep the tab open.",
  "Помоги данным": "Help the data", "Цены собирает": "Prices are collected by", ". Если поставишь их клиент, рынки, которые ты открываешь в игре, будут попадать в базу — данные станут свежее для всех.":
    ". If you install their client, markets you open in game go into the database — data gets fresher for everyone.",
  "🔄 Как сделать цены свежее": "🔄 How to get fresher prices", "1. Скачай клиент на": "1. Download the client at",
  "2. Запусти его вместе с игрой — он только читает данные рынка, ничего не меняет в игре.": "2. Run it with the game — it only reads market data and changes nothing in the game.",
  "3. Открывай рынки в городах и листай нужные категории — через пару минут цены обновятся на сайте у всех.": "3. Open city markets and browse categories — prices update on the site for everyone in a couple of minutes.",
  "Работает только с ПК-версией игры. Чем больше игроков с клиентом, тем свежее цены.": "Works only with the PC version. The more players with the client, the fresher the prices.",
  "📲 Приложение на телефон": "📲 Phone app", "меню ⋮ → «Установить приложение» или кнопка «📲 Установить» вверху.": "menu ⋮ → «Install app» or the «📲 Install» button at the top.",
  "кнопка «Поделиться» → «На экран Домой».": "«Share» button → «Add to Home Screen».",
  "Приложение открывается на весь экран и запускается даже без интернета (для цен интернет, конечно, нужен).": "The app opens full-screen and starts even offline (prices need internet, of course).",
  "💬 Отзыв или идея": "💬 Feedback or idea", "Что понравилось, что сломалось, что добавить?": "What did you like, what broke, what to add?",
  "Как с тобой связаться (необязательно): Discord, Telegram…": "How to reach you (optional): Discord, Telegram…", "Отправить": "Send", "Закрыть": "Close",
  "Отправляю…": "Sending…", "✅ Спасибо! Отзыв отправлен.": "✅ Thanks! Feedback sent.", "Не удалось отправить:": "Couldn't send:",
  // ---- короткие слова (заменяются только целыми словами)
  "шт.": "pcs", "шт.)": "pcs)", "ч": "h", "дн": "d", "дн.": "d", "млн": "M", "млрд": "B", "тыс": "k", "кг": "kg", "мин ·": "min ·", "и": "and", "с": "from", "на": "on",
  "новых": "new", "новых сделок": "new deals", "Ошибка": "Error", "Ошибка:": "Error:", "Ссылка": "Link", "Ссылка:": "Link:", "✓ Ссылка скопирована": "✓ Link copied",
  "Не указан адрес прокси": "Proxy address not set", "Сервер цен не отвечает": "Price server doesn't respond", "ничего не выбрано": "nothing selected",
  "не выбрано ни одного предмета": "no items selected", "не выбрано ни одного предмета — проверь категории, тиры и зачарования": "no items selected — check categories, tiers and enchantments",
  "По настройкам не выбран ни один предмет.": "Your settings select no items.", "Выбери хотя бы одно качество и способ продажи.": "Pick at least one quality and sale method.",
  // ---- добавлено после проверки
  "Продаётся реже раза в день": "Sells less than once a day", "Раздел": "Section", "Таблица для копирования": "Table to copy",
  "https://albion-proxy.твой-ник.workers.dev": "https://albion-proxy.your-name.workers.dev", "Отзыв": "Feedback",
  "График средней цены по городам": "Average price chart by city", "Сколько штук реально купил": "How many you actually bought",
  "Отметь, когда купишь — запишется в «Мои сделки»": "Tick when bought — it's recorded in «My trades»", "Убрать из рейса": "Remove from trip",
  "Где дешевле": "Where cheapest", "Где дороже": "Where highest", "скрыто ненадёжных:": "unreliable hidden:", "(редко продаются или цена завышена)": "(rarely sell or inflated price)",
  "без свежих цен:": "no fresh prices:", "График курса золота": "Gold price chart", "Гильдия для сравнения": "Guild to compare",
  "Открыть на килборде игры": "Open on the game killboard", "нет цены": "no price", "Активность по дням недели и часам": "Activity by weekday and hour",
  "Столбчатая диаграмма продаж": "Sales bar chart", "Убрать": "Remove", "Перестать следить": "Stop watching", "Сколько купил": "How many bought",
  "О предмете": "About this item", "Задать целевую цену": "Set a price alert", "Поделиться": "Share",
  "Качество предмета": "Item quality", "продажа в заказ": "instant sell", "продажа своим лотом": "sell order",
  "расчётная прибыль": "estimated profit", "Цены из ссылки на момент сканирования.": "Prices in this link are from the time of the scan.",
};

let I18N_RE = null;
function trText(s) {
  if (LANG !== "en" || !s || !/[А-Яа-яЁё]/.test(s)) return s;
  s = s.replace(/\s+/g, " ");   // в разметке фразы бывают разбиты переносами строк
  if (!I18N_RE) {
    const keys = Object.keys(I18N).filter(k => I18N[k] !== "").sort((a, b) => b.length - a.length)
      .map(k => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    I18N_RE = new RegExp(`(?<![А-Яа-яЁё])(${keys.join("|")})(?![А-Яа-яЁё])`, "g");
  }
  return s.replace(I18N_RE, m => I18N[m]);
}

function trNode(root) {
  if (LANG !== "en" || !root) return;
  if (root.nodeType === 3) { const t = trText(root.nodeValue); if (t !== root.nodeValue) root.nodeValue = t; return; }
  if (root.nodeType !== 1 || root.closest("[data-no-i18n], code, textarea")) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement && n.parentElement.closest("[data-no-i18n], code, textarea, script, style")) continue;
    const t = trText(n.nodeValue); if (t !== n.nodeValue) n.nodeValue = t;
  }
  const els = [root, ...root.querySelectorAll("[placeholder], [title], [aria-label]")];
  for (const el of els) for (const a of ["placeholder", "title", "aria-label"]) {
    const v = el.getAttribute && el.getAttribute(a);
    if (v) { const t = trText(v); if (t !== v) el.setAttribute(a, t); }
  }
}

function initI18n() {
  const btn = document.getElementById("langBtn");
  if (btn) {
    btn.textContent = LANG === "en" ? "RU" : "EN";
    btn.title = LANG === "en" ? "Русская версия" : "English version";
    btn.setAttribute("data-no-i18n", "");
    btn.addEventListener("click", () => {
      const next = LANG === "en" ? "ru" : "en";
      const url = new URL(location.href);
      try {
        localStorage.setItem("lang", JSON.stringify(next));
        url.searchParams.delete("lang");
      } catch { url.searchParams.set("lang", next); }
      if (url.href === location.href) location.reload();
      else location.replace(url.href);
    });
  }
  if (LANG !== "en") return;
  document.documentElement.lang = "en";
  document.title = trText(document.title);
  for (const link of document.querySelectorAll(".home-section-links a[data-en-href]")) {
    link.setAttribute("href", link.dataset.enHref);
  }
  trNode(document.body);
  new MutationObserver(muts => {
    for (const m of muts) {
      if (m.type === "characterData") trNode(m.target);
      else { m.addedNodes.forEach(trNode); if (m.type === "attributes") trNode(m.target); }
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "title", "aria-label"] });
}
document.addEventListener("DOMContentLoaded", initI18n);
