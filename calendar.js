"use strict";

const persianDigits = "۰۱۲۳۴۵۶۷۸۹";
const gregorianMonths = [
  "",
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const seasons = [
  { name: "SPRING", fa: "بهار", startMonth: 1, color: "#199B62" },
  { name: "SUMMER", fa: "تابستان", startMonth: 4, color: "#E99A00" },
  { name: "AUTUMN", fa: "پاییز", startMonth: 7, color: "#B84A32" },
  { name: "WINTER", fa: "زمستان", startMonth: 10, color: "#3568A8" },
];

const PAPER_SIZES = {
  poster: { w: 930, h: 500, label: "930×500 mm" },
  a1: { w: 841, h: 594, label: "841×594 mm" },
  a2: { w: 594, h: 420, label: "594×420 mm" },
  a3: { w: 420, h: 297, label: "420×297 mm" },
};

const THEME_STORAGE_KEY = "phicloud_theme";

let zoomMultiplier = 1;
let currentTodayKey = "";

function toFa(value) {
  return String(value).replace(/[0-9]/g, (digit) => persianDigits[Number(digit)]);
}

function toLatinDigits(str) {
  return String(str).replace(/[۰-۹]/g, (d) => String(persianDigits.indexOf(d)));
}

function detectTodaySolarKey() {
  try {
    const parts = new Intl.DateTimeFormat("en-US-u-ca-persian", {
      year: "numeric",
      month: "numeric",
      day: "numeric",
    }).formatToParts(new Date());
    const y = toLatinDigits(parts.find((p) => p.type === "year")?.value || "");
    const m = toLatinDigits(parts.find((p) => p.type === "month")?.value || "");
    const d = toLatinDigits(parts.find((p) => p.type === "day")?.value || "");
    if (y && m && d) {
      return `${Number(y)}-${Number(m)}-${Number(d)}`;
    }
  } catch {
    // Fallback ignored
  }
  return "";
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function loadCalendarData() {
  if (window.CALENDAR_1405_DATA) {
    return window.CALENDAR_1405_DATA;
  }

  const response = await fetch("./events-1405.json", { cache: "no-cache" });
  if (!response.ok) {
    throw new Error(`Cannot load events-1405.json: HTTP ${response.status}`);
  }

  const data = await response.json();
  if (!data || data.schema_version !== 2 || !Array.isArray(data.months) || !Array.isArray(data.days)) {
    throw new Error("events-1405.json must use schema_version 2 with months and days arrays.");
  }
  return data;
}

function groupDaysByMonth(days) {
  const groups = new Map();
  for (const day of days) {
    const monthNumber = Number(day.solar.month);
    if (!groups.has(monthNumber)) groups.set(monthNumber, []);
    groups.get(monthNumber).push(day);
  }
  for (const monthDays of groups.values()) {
    monthDays.sort((a, b) => Number(a.solar.day) - Number(b.solar.day));
  }
  return groups;
}

function rangeLabel(values) {
  const unique = [...new Set(values.filter(Boolean))];
  if (unique.length <= 1) return unique[0] || "";
  return `${unique[0]} — ${unique[unique.length - 1]}`;
}

function openDayModal(day, isToday) {
  const backdrop = document.getElementById("dayModal");
  const title = document.getElementById("dayModalTitle");
  const sub = document.getElementById("dayModalSub");
  const badges = document.getElementById("dayModalBadges");
  const eventsList = document.getElementById("dayModalEvents");
  if (!backdrop || !title || !sub || !badges || !eventsList) return;

  title.textContent = `${day.weekday.name}، ${toFa(day.solar.day)} ${day.solar.month_name} ${toFa(day.solar.year)}`;
  sub.textContent = `${toFa(day.hijri.day)} ${day.hijri.month_name} ${toFa(day.hijri.year)}  ·  ${day.gregorian.day} ${gregorianMonths[day.gregorian.month]} ${day.gregorian.year}`;

  badges.textContent = "";
  if (isToday) {
    badges.append(element("span", "day-modal-badge is-today", "امروز"));
  }
  if (day.is_holiday) {
    badges.append(element("span", "day-modal-badge is-holiday", "تعطیل رسمی"));
  } else if (day.is_friday) {
    badges.append(element("span", "day-modal-badge is-holiday", "تعطیل (جمعه)"));
  }

  eventsList.textContent = "";
  const allEvents = Array.isArray(day.display_events) ? day.display_events : [];
  if (allEvents.length === 0) {
    eventsList.append(element("li", "", "مناسبت خاصی برای این روز ثبت نشده است."));
  } else {
    for (const ev of allEvents) {
      eventsList.append(element("li", "", ev));
    }
  }

  backdrop.hidden = false;
  document.getElementById("dayModalClose")?.focus();
}

function closeDayModal() {
  const backdrop = document.getElementById("dayModal");
  if (backdrop) backdrop.hidden = true;
}

function renderDayCell(day) {
  const key = `${Number(day.solar.year)}-${Number(day.solar.month)}-${Number(day.solar.day)}`;
  const isToday = Boolean(currentTodayKey && key === currentTodayKey);

  const classes = ["day-cell"];
  if (day.is_friday) classes.push("friday");
  if (day.is_holiday) classes.push("holiday");
  if (isToday) classes.push("is-today");

  const cell = element("article", classes.join(" "));
  cell.setAttribute("role", "button");
  cell.setAttribute("tabindex", "0");
  cell.setAttribute("aria-label", `${day.solar.label}${isToday ? " (امروز)" : ""}`);
  if (isToday) {
    const label = document.getElementById("todayLabel");
    if (label) label.textContent = `امروز: ${toFa(day.solar.day)} ${day.solar.month_name} ${toFa(day.solar.year)}`;
  }

  const solarRow = element("div", "solar-row");
  const dayCalendarDates = element("div", "day-calendar-dates");
  dayCalendarDates.append(element("span", "weekday-full", day.weekday.name));

  const dateStack = element("div", "date-stack");
  dateStack.append(element("span", "hijri-date", `${toFa(day.hijri.day)} ${day.hijri.month_name}`));
  dateStack.append(element("span", "gregorian-date", `${day.gregorian.day} ${gregorianMonths[day.gregorian.month]}`));
  dayCalendarDates.append(dateStack);

  const dayIdentity = element("div", "day-identity");
  dayIdentity.append(element("span", "day-number", toFa(day.solar.day)));
  dayIdentity.append(element("span", "solar-label", day.solar.month_name));
  if (day.is_holiday) {
    dayIdentity.append(element("span", "holiday-badge", "تعطیل رسمی"));
  } else if (day.is_friday) {
    dayIdentity.append(element("span", "holiday-badge friday-holiday-badge", "تعطیل"));
  }
  solarRow.append(dayCalendarDates, dayIdentity);

  const eventBox = element("div", "event-text");
  for (const eventName of day.display_events.slice(0, 3)) {
    eventBox.append(element("span", "event-line", eventName));
  }

  cell.append(solarRow, eventBox);
  cell.addEventListener("click", () => openDayModal(day, isToday));
  cell.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openDayModal(day, isToday);
    }
  });

  return cell;
}

function renderBlankCell(slotNumber, month) {
  const classes = ["day-cell", "blank", `blank-slot-${slotNumber}`];
  if (month.number >= 7) classes.push("merged-blank");
  if (month.number === 7 && slotNumber === 31) classes.push("merged-start");
  if (month.number === 12) classes.push("merged-end");
  const cell = element("div", classes.join(" "));
  cell.setAttribute("aria-label", `روز ${toFa(slotNumber)} ندارد`);
  return cell;
}

function renderMonthPanel(month, monthDays) {
  const panel = element("aside", "month-panel");
  panel.style.setProperty("--month-color", month.color);

  const title = element("div", "month-title");
  title.append(element("strong", "month-name", month.name));
  title.append(element("span", "month-latin", month.latin));

  const details = element("div", "month-details");
  const gregorianRange = rangeLabel(monthDays.map((day) => gregorianMonths[day.gregorian.month]));
  const hijriRange = rangeLabel(monthDays.map((day) => day.hijri.month_name));

  const gregorianLine = element("span", "month-calendar-range gregorian-range");
  gregorianLine.setAttribute("aria-label", `ماه‌های میلادی: ${gregorianRange}`);
  gregorianLine.append(element("span", "", gregorianRange));

  const hijriLine = element("span", "month-calendar-range hijri-range");
  hijriLine.setAttribute("aria-label", `ماه‌های قمری: ${hijriRange}`);
  hijriLine.append(element("span", "", hijriRange));

  details.append(gregorianLine, hijriLine);
  panel.append(title, details);
  return panel;
}

function renderSeasonPanels(calendarGrid) {
  for (const season of seasons) {
    const panel = element("aside", "season-panel");
    panel.style.setProperty("--season-color", season.color);
    panel.style.gridRow = `${season.startMonth} / span 3`;
    panel.setAttribute("aria-label", season.name);

    const word = element("span", "season-word");
    for (const letter of season.name) {
      word.append(element("span", "season-letter", letter));
    }
    panel.append(word);
    calendarGrid.append(panel);
  }
}

function renderMergedBrand(calendarGrid) {
  const brand = element("aside", "merged-brand");
  brand.setAttribute(
    "aria-label",
    "تقویم ۱۴۰۵ هجری شمسی، ۲۰۲۶ تا ۲۰۲۷ میلادی، ۱۴۴۷ تا ۱۴۴۸ هجری قمری، c.phicloud.ir",
  );

  const years = element("div", "brand-years");
  years.append(
    element("strong", "brand-year-title", "تقویم ۱۴۰۵"),
    element("span", "brand-year-range", "2026–2027"),
    element("span", "brand-year-range", "۱۴۴۷–۱۴۴۸"),
  );

  const siteName = element("span", "site-word");
  for (const letter of "C.PHICLOUD.IR") {
    siteName.append(element("span", "site-letter", letter));
  }

  const qr = element("img", "site-qr");
  qr.src = "./qr-phicloud.svg";
  qr.alt = "QR c.phicloud.ir";
  brand.append(years, siteName, qr);
  calendarGrid.append(brand);
}

function renderCalendar(data) {
  const calendarGrid = document.getElementById("calendarGrid");
  const dayColumns = Number(data.layout.day_columns);

  const groupedDays = groupDaysByMonth(data.days);
  calendarGrid.textContent = "";
  renderSeasonPanels(calendarGrid);
  renderMergedBrand(calendarGrid);

  for (const month of data.months) {
    const row = element("article", "month-row");
    row.style.setProperty("--month-color", month.color);

    const dayGrid = element("div", "day-grid");
    const monthDays = groupedDays.get(Number(month.number)) || [];
    const dayMap = new Map(monthDays.map((day) => [Number(day.solar.day), day]));

    for (let slot = 1; slot <= dayColumns; slot += 1) {
      const day = dayMap.get(slot);
      dayGrid.append(day ? renderDayCell(day) : renderBlankCell(slot, month));
    }

    row.append(dayGrid, renderMonthPanel(month, monthDays));
    calendarGrid.append(row);
  }
}

function updatePrintSize(size) {
  const safe = PAPER_SIZES[size] ? size : "poster";
  document.body.dataset.printSize = safe;
  updatePrintPageStyle(safe);
  const dim = document.getElementById("sizeDim");
  if (dim) dim.textContent = PAPER_SIZES[safe].label;

  for (const option of document.querySelectorAll(".size-option")) {
    const active = option.dataset.printSize === safe;
    option.classList.toggle("is-active", active);
    option.setAttribute("aria-pressed", String(active));
  }
}

function updatePrintPageStyle(size) {
  const meta = PAPER_SIZES[size] || PAPER_SIZES.poster;
  let style = document.getElementById("dynamicPrintPage");
  if (!style) {
    style = document.createElement("style");
    style.id = "dynamicPrintPage";
    document.head.append(style);
  }
  style.textContent = `@page { size: ${meta.w}mm ${meta.h}mm; margin: 0; }`;
}

function applyTheme(theme) {
  const safe = theme === "light" ? "light" : "dark";
  document.body.dataset.uiTheme = safe;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", safe === "light" ? "#eef2f6" : "#080b12");
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, safe);
  } catch {
    // Ignore storage errors
  }
}

function fitSheet() {
  const stage = document.getElementById("stage");
  const paperMat = document.getElementById("paperMat");
  const wrap = document.getElementById("sheetWrap");
  const sheet = document.getElementById("calendarSheet");
  if (!stage || !paperMat || !wrap || !sheet || window.matchMedia("print").matches) {
    return;
  }

  const cs = window.getComputedStyle(stage);
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const availableWidth = Math.max(260, stage.clientWidth - padX - 4);

  const sizeKey = document.body.dataset.printSize || "poster";
  const paper = PAPER_SIZES[sizeKey] || PAPER_SIZES.poster;
  const aspect = paper.h / paper.w;

  const baseSheetW = sheet.offsetWidth || 3515;
  const baseSheetH = sheet.offsetHeight || 1890;

  // Base fit so the poster (or ISO paper mat) sits cleanly centered with symmetric margins
  const fitScale = Math.min(1, availableWidth / baseSheetW);
  const scale = fitScale * zoomMultiplier;

  const scaledSheetW = Math.round(baseSheetW * scale);
  const scaledSheetH = Math.round(baseSheetH * scale);

  document.documentElement.style.setProperty("--sheet-scale", String(scale));
  wrap.style.width = `${scaledSheetW}px`;
  wrap.style.height = `${scaledSheetH}px`;

  if (sizeKey === "poster") {
    paperMat.style.width = `${scaledSheetW}px`;
    paperMat.style.height = `${scaledSheetH}px`;
  } else {
    // Preview true ISO paper aspect ratio framing the scaled calendar
    const matW = scaledSheetW;
    const matH = Math.max(scaledSheetH, Math.round(matW * aspect));
    paperMat.style.width = `${matW}px`;
    paperMat.style.height = `${matH}px`;
  }
}

function readInitialTheme() {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Ignore storage errors
  }
  return "dark";
}

async function init() {
  applyTheme(readInitialTheme());
  currentTodayKey = detectTodaySolarKey();

  const data = await loadCalendarData();
  renderCalendar(data);
  updatePrintSize(document.body.dataset.printSize || "poster");
  fitSheet();

  document.getElementById("printButton").addEventListener("click", () => window.print());
  document.getElementById("themeToggleBtn").addEventListener("click", () => {
    applyTheme(document.body.dataset.uiTheme === "dark" ? "light" : "dark");
  });

  document.getElementById("zoomInBtn").addEventListener("click", () => {
    zoomMultiplier = Math.min(2.6, Number((zoomMultiplier + 0.25).toFixed(2)));
    fitSheet();
  });
  document.getElementById("zoomOutBtn").addEventListener("click", () => {
    zoomMultiplier = Math.max(0.75, Number((zoomMultiplier - 0.25).toFixed(2)));
    fitSheet();
  });
  document.getElementById("zoomFitBtn").addEventListener("click", () => {
    zoomMultiplier = 1;
    fitSheet();
  });

  for (const option of document.querySelectorAll(".size-option")) {
    option.addEventListener("click", () => {
      updatePrintSize(option.dataset.printSize);
      fitSheet();
    });
  }

  document.getElementById("dayModalClose").addEventListener("click", closeDayModal);
  document.getElementById("dayModal").addEventListener("click", (e) => {
    if (e.target.id === "dayModal") closeDayModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDayModal();
  });

  window.addEventListener("resize", fitSheet);
  window.addEventListener("load", fitSheet);
}

init().catch((error) => {
  console.error(error);
  const calendarGrid = document.getElementById("calendarGrid");
  if (calendarGrid) {
    calendarGrid.textContent = "خطا در بارگذاری events-1405.json";
  }
});
