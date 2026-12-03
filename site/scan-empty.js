"use strict";

function scanEmptyDiagnosis(state, en) {
  const { visible = 0, deals = 0, eligible = 0, report, invalid, networkError, failed = 0, covered = 0, changed } = state;
  const text = (code, ru, eng, note, enNote, action) => ({
    code, title: en ? eng : ru, note: en ? enNote : note, action,
  });
  const settings = field => ({ type: "settings", field });
  const retry = type => ({ type });
  if (visible && !invalid) return null;
  if (invalid === "items") return text("items", "Нечего сканировать", "Nothing to scan",
    "Выбери категории, тиры и зачарования, для которых в списке есть предметы.",
    "Select categories, tiers and enchantments that contain items.", settings("catChips"));
  if (invalid === "options") return text("options", "Не хватает настроек скана", "Scan settings are incomplete",
    "Выбери хотя бы одно качество и способ продажи.", "Select at least one quality and sale method.", settings(state.field));
  if (invalid === "routes") return text("routes", "Нет пары городов для сравнения", "No city pair to compare",
    "Города покупки и продажи должны отличаться. Проверь выбранные города, способ продажи и фильтр безопасных маршрутов.",
    "The buy and sell cities must differ. Check the cities, sale method and safe-routes filter.", settings("fromChips"));
  if (deals && !eligible) return text("volume", "Сделки скрыты фильтром спроса", "Deals are hidden by the volume filter",
    "Найденные сделки не проходят минимум продаж в день. Проверь этот порог или оставь его без изменений.",
    "The deals found do not meet the minimum daily sales. Review that limit or leave it unchanged.", settings("minVolume"));
  if (deals) return text("view", "Сделки есть, но скрыты фильтрами списка", "Deals are hidden by display filters",
    "Можно очистить строку поиска и выбрать «Все». Настройки сканирования останутся прежними.",
    "Clear the search and select All without changing scan settings.", retry("clear"));
  if (changed) return text("changed", "Настройки изменились", "Settings changed",
    "Последний скан выполнен с другими фильтрами. Запусти новый, чтобы проверить текущие.",
    "The previous scan used different filters. Scan again to check the current settings.", retry("scan"));
  if (networkError || failed) return text("network", covered ? "Не все цены загрузились" : "Цены не загрузились", covered ? "Some prices did not load" : "Prices did not load",
    failed ? `Не получены цены по ${failed} поз. Пока рано делать вывод, что сделок нет.` : "Не удалось завершить скан. Проверь подключение и повтори.",
    failed ? `Prices could not be loaded for ${failed} items. It is too early to conclude there are no deals.` : "The scan could not finish. Check your connection and try again.",
    retry(failed ? "retry" : "scan"));
  if (!report) return text("initial", "Проверь рынок", "Check the market",
    "Запусти сканирование, чтобы сравнить цены в выбранных городах.", "Start a scan to compare prices in the selected cities.", retry("scan"));
  if (!covered) return text("no-data", "По выбранным предметам нет данных", "No data for the selected items",
    "Сервис цен ответил, но не вернул котировки. Попробуй другую категорию или повтори скан позже.",
    "The price service responded without quotes. Try another category or scan again later.", settings("catChips"));
  const { profit = 0, roi = 0, roiCap = 0 } = report;
  if (profit || roi || roiCap) {
    const field = profit >= roi && profit >= roiCap ? "minProfit" : roi >= roiCap ? "minRoi" : "maxRoi";
    const name = en ? {minProfit:"minimum profit",minRoi:"minimum ROI",maxRoi:"maximum ROI"}[field] :
      {minProfit:"мин. прибыль",minRoi:"мин. доходность",maxRoi:"верхний порог доходности"}[field];
    return text("profit", "Прибыльные варианты отсеяли пороги", "Profit filters excluded some positive deals",
      `Часть вариантов с прибылью не проходит «${name}».${field === "maxRoi" ? " Слишком высокий ROI может означать подозрительную цену." : ""}`,
      `Some positive deals failed the ${name} filter.${field === "maxRoi" ? " Unusually high ROI can indicate a suspect price." : ""}`, settings(field));
  }
  if (report.stale || report.staleSell) return text("stale", "Часть котировок устарела", "Some quotes are too old",
    "Некоторые цены покупки или продажи старше выбранного лимита. Если увеличишь лимит, перепроверь цену в игре перед покупкой.",
    "Some buy or sell prices exceed the age limit. If you increase it, verify the price in-game before buying.", settings("maxAge"));
  if (report.budget) return text("budget", "Часть цен покупки выше лимита", "Some buy prices exceed your limit",
    "Проверь максимальную цену покупки. Повышать лимит стоит только если это укладывается в бюджет.",
    "Review the maximum buy price. Increase it only if that fits your budget.", settings("maxBuy"));
  if (report.nonPositive) return text("loss", "Свежие пары не дали чистой прибыли", "Fresh routes did not yield a net profit",
    "После налогов часть проверенных маршрутов убыточна или в ноль. Попробуй другие города или категории.",
    "Some checked routes break even or lose money after fees. Try different cities or categories.", settings("toChips"));
  return text("missing", "Не хватило сопоставимых цен", "Not enough comparable prices",
    "В выбранных городах не нашлось свежих пар покупки и продажи. Можно поискать по большему числу городов.",
    "No fresh buy and sell price pairs were found in the selected cities. Try more cities.", settings("toChips"));
}
