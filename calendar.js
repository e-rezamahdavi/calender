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

const gregorianShortMonths = [
  "",
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const seasons = [
  { name: "SPRING", fa: "بهار", startMonth: 1, color: "#199B62" },
  { name: "SUMMER", fa: "تابستان", startMonth: 4, color: "#E99A00" },
  { name: "AUTUMN", fa: "پاییز", startMonth: 7, color: "#B84A32" },
  { name: "WINTER", fa: "زمستان", startMonth: 10, color: "#3568A8" },
];

const POSTER_THEMES = {
  classic: { label: "رنگی کلاسیک" },
  "bw-pro": { label: "سیاه‌وسفید حرفه‌ای" },
  "bw-bold": { label: "سیاه‌وسفید پوستری" },
  ocean: { label: "اقیانوس φ Cloud" },
  warm: { label: "گرم و مینیمال" },
};

const POSTER_FONTS = {
  vazirmatn: { label: "وزیرمتن" },
  plex: { label: "IBM Plex" },
  naskh: { label: "نوتو نسخ" },
  kufi: { label: "نوتو کوفی" },
  amiri: { label: "امیری" },
};

const POSTER_LAYOUTS = {
  "classic-grid": { label: "کلاسیک ۳۱ستونه", domMode: "grid", baseW: 930, baseH: 500, cellW: 25.87, cellH: 39.2 },
  "readable-annual": { label: "بازطراحی بزرگ‌خوان", domMode: "readable", baseW: 930, baseH: 580, cellW: 27.62, cellH: 44.9 },
  "swiss-clean": { label: "سوئیسی چاپ‌محور", domMode: "grid", baseW: 930, baseH: 500, cellW: 26.2, cellH: 39.6 },
  "monthly-cards": { label: "کارت‌های ۱۲ ماه", domMode: "cards", baseW: 930, baseH: 650, cellW: 30.8, cellH: 20.3 },
  "annual-table": { label: "ماتریس برنامه‌ریزی", domMode: "grid", baseW: 930, baseH: 500, cellW: 26.2, cellH: 39.6 },
};

const WEEKDAY_NAMES = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"];

const PAPER_SIZES = {
  poster: { w: 930, h: 500, label: "930×500 mm" },
  xl: { w: 1200, h: 650, label: "1200×650 mm" },
  b1: { w: 1000, h: 700, label: "1000×700 mm" },
  a0: { w: 1189, h: 841, label: "1189×841 mm" },
  a1: { w: 841, h: 594, label: "841×594 mm" },
  a2: { w: 594, h: 420, label: "594×420 mm" },
  a3: { w: 420, h: 297, label: "420×297 mm" },
  a4: { w: 297, h: 210, label: "297×210 mm" },
};

const STORAGE_UI_THEME = "phicloud_theme";
const STORAGE_POSTER_THEME = "phi_calendar.v1.poster_theme";
const STORAGE_POSTER_FONT = "phi_calendar.v1.poster_font";
const STORAGE_POSTER_LAYOUT = "phi_calendar.v1.poster_layout";
const STORAGE_PRINT_SIZE = "phi_calendar.v1.print_size";
const STORAGE_PRINT_OPTS = "phi_calendar.v1.print_opts";
const STORAGE_TEXT_SCALE = "phi_calendar.v1.text_scale";
const STORAGE_CELL_SPACING = "phi_calendar.v1.cell_spacing";

let zoomMultiplier = 1;
let currentTodayKey = "";
let cachedCalendarData = null;
let renderedDomMode = "";
let calendarDaysByKey = new Map();
let dayCellElements = new Map();
let selectedDay = null;
let quickAddType = "deadline";
let toastTimer = null;

let printOpts = {
  inkBoost: false,
  printLegend: false,
  cropMarks: false,
  noteLines: false,
};

function toFa(value) {
  return String(value).replace(/[0-9]/g, (digit) => persianDigits[Number(digit)]);
}

function toLatinDigits(str) {
  return String(str).replace(/[۰-۹]/g, (d) => String(persianDigits.indexOf(d)));
}

function readLocal(key, fallback = null) {
  try {
    const v = window.localStorage.getItem(key);
    return v !== null ? v : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors
  }
}

function loadPrintOpts() {
  try {
    const parsed = JSON.parse(readLocal(STORAGE_PRINT_OPTS, "{}"));
    if (parsed && typeof parsed === "object") {
      printOpts = {
        inkBoost: Boolean(parsed.inkBoost),
        printLegend: Boolean(parsed.printLegend),
        cropMarks: Boolean(parsed.cropMarks),
        noteLines: Boolean(parsed.noteLines),
      };
    }
  } catch {
    // Ignore malformed JSON
  }
}

function savePrintOpts() {
  writeLocal(STORAGE_PRINT_OPTS, JSON.stringify(printOpts));
}

function formatDurationFa(totalMin) {
  const m = Math.max(0, Math.round(totalMin));
  if (m === 0) return "0 دقیقه";
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem} دقیقه`;
  if (rem === 0) return `${h} ساعت`;
  return `${h} ساعت و ${rem} دقیقه`;
}

function showToast(message, isError = false) {
  const el = document.getElementById("calToast");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("is-error", isError);
  el.hidden = false;
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.hidden = true;
  }, 3200);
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

/* === Theme & Print Studio Engine === */
function applyPosterTheme(themeKey, persist = true) {
  const safe = POSTER_THEMES[themeKey] ? themeKey : "classic";
  document.body.dataset.posterTheme = safe;

  const badge = document.getElementById("activeThemeBadge");
  if (badge) badge.textContent = POSTER_THEMES[safe].label;

  for (const btn of document.querySelectorAll("[data-poster-theme]")) {
    const active = btn.dataset.posterTheme === safe;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  }

  // Automatically suggest crisp print legend when switching to B&W Pro if not yet customized
  if (persist) {
    writeLocal(STORAGE_POSTER_THEME, safe);
  }
  updateQualityAdvisor();
}

function applyPosterFont(fontKey, persist = true) {
  const safe = POSTER_FONTS[fontKey] ? fontKey : "vazirmatn";
  document.body.dataset.posterFont = safe;

  const badge = document.getElementById("activeFontBadge");
  if (badge) badge.textContent = POSTER_FONTS[safe].label;

  for (const btn of document.querySelectorAll("[data-poster-font]")) {
    const active = btn.dataset.posterFont === safe;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  }

  if (persist) writeLocal(STORAGE_POSTER_FONT, safe);
  updateQualityAdvisor();
  fitSheet();
}

function applyPosterLayout(layoutKey, persist = true) {
  const safe = POSTER_LAYOUTS[layoutKey] ? layoutKey : "classic-grid";
  const layout = POSTER_LAYOUTS[safe];
  document.body.dataset.posterLayout = safe;
  document.documentElement.style.setProperty("--base-sheet-w", `${layout.baseW}mm`);
  document.documentElement.style.setProperty("--base-sheet-h", `${layout.baseH}mm`);

  const badge = document.getElementById("activeLayoutBadge");
  if (badge) badge.textContent = layout.label;

  for (const btn of document.querySelectorAll("[data-poster-layout]")) {
    const active = btn.dataset.posterLayout === safe;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  }

  if (cachedCalendarData && renderedDomMode !== layout.domMode) {
    renderCalendar(cachedCalendarData);
    refreshPosterIndicators();
  }

  if (persist) writeLocal(STORAGE_POSTER_LAYOUT, safe);
  updatePrintPageStyle(document.body.dataset.printSize || "poster");
  updateQualityAdvisor();
  fitSheet();
}

function applyTextScale(value, persist = true) {
  const num = Math.max(0.85, Math.min(1.35, Number(value) || 1));
  const rounded = Number(num.toFixed(2));
  document.documentElement.style.setProperty("--text-scale", String(rounded));
  document.body.dataset.textScaled = Math.abs(rounded - 1) > 0.005 ? "1" : "0";

  const slider = document.getElementById("optTextScale");
  const label = document.getElementById("textScaleVal");
  if (slider) slider.value = String(rounded);
  if (label) label.textContent = `${Math.round(rounded * 100)}%`;

  if (persist) writeLocal(STORAGE_TEXT_SCALE, String(rounded));
}

function applyCellSpacing(mode, persist = true) {
  const safe = mode === "compact" || mode === "relaxed" ? mode : "normal";
  document.body.dataset.cellSpacing = safe;

  for (const btn of document.querySelectorAll("[data-cell-spacing]")) {
    const active = btn.dataset.cellSpacing === safe;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  }

  if (persist) writeLocal(STORAGE_CELL_SPACING, safe);
}

function updateQualityAdvisor() {
  const box = document.getElementById("printQualityAdvisor");
  const titleEl = document.getElementById("advTitle");
  const metricsEl = document.getElementById("advMetrics");
  const descEl = document.getElementById("advDesc");
  const fixBtn = document.getElementById("advQuickFixBtn");
  if (!box || !titleEl || !metricsEl || !descEl || !fixBtn) return;

  const sizeKey = document.body.dataset.printSize || "poster";
  const layoutKey = document.body.dataset.posterLayout || "classic-grid";
  const fontKey = document.body.dataset.posterFont || "vazirmatn";
  const paper = PAPER_SIZES[sizeKey] || PAPER_SIZES.poster;
  const layout = POSTER_LAYOUTS[layoutKey] || POSTER_LAYOUTS["classic-grid"];

  const marginMm = printOpts.cropMarks ? 12 : 0;
  const usableW = Math.max(100, paper.w - marginMm * 2);
  const usableH = Math.max(100, paper.h - marginMm * 2);
  const scale = Math.min(usableW / layout.baseW, usableH / layout.baseH);
  const cellW = layout.cellW * scale;
  const cellH = layout.cellH * scale;
  const fillPct = Math.round(((layout.baseW * scale * layout.baseH * scale) / (paper.w * paper.h)) * 100);

  metricsEl.textContent = `${cellW.toFixed(1)}×${cellH.toFixed(1)} mm · ${fillPct}%`;
  fixBtn.hidden = true;
  fixBtn.onclick = null;

  if (layoutKey === "monthly-cards") {
    if (cellW >= 13) {
      box.dataset.level = "good";
      titleEl.textContent = "وضوح عالی و پرکردن کامل کاغذ";
      descEl.textContent = `ابعاد هر خانه روز ${cellW.toFixed(1)}×${cellH.toFixed(1)} میلی‌متر است. این طرح برای چاپ سیاه‌وسفید و خواندن از فاصله بسیار تیز و کم‌مصرف است.`;
    } else if (cellW >= 9.2) {
      box.dataset.level = "good";
      titleEl.textContent = "بهترین انتخاب برای چاپ اقتصادی A4";
      descEl.textContent = `چیدمان ۴×۳ نزدیک به ${fillPct}% کاغذ را پر می‌کند و اعداد بسیار خواناتر از جدول ۳۱ستونه چاپ می‌شوند.${fontKey !== "plex" ? " فونت IBM Plex وضوح لیزری را بیشتر می‌کند." : ""}`;
      if (fontKey !== "plex") {
        fixBtn.hidden = false;
        fixBtn.textContent = "تغییر فونت به IBM Plex (تیزتر)";
        fixBtn.onclick = () => applyPosterFont("plex", true);
      }
    } else {
      box.dataset.level = "ok";
      titleEl.textContent = "قابل خواندن از نزدیک";
      descEl.textContent = "برای وضوح بهتر، فونت IBM Plex و گزینه تقویت کنتراست را روشن کنید.";
    }
    return;
  }

  // 31-column layouts
  if (cellW >= 18) {
    box.dataset.level = "good";
    titleEl.textContent = "کیفیت چاپ دیواری عالی";
    descEl.textContent = `هر روز ${cellW.toFixed(1)} میلی‌متر عرض دارد؛ مناسبت‌ها و تاریخ‌های قمری و میلادی کاملاً برداری و خوانا چاپ می‌شوند.`;
  } else if (cellW >= 12.2) {
    box.dataset.level = "ok";
    titleEl.textContent = "مناسب چاپ متوسط (A3 / A2)";
    descEl.textContent =
      layoutKey === "annual-table"
        ? "چون متن مناسبت‌های ریز پنهان است، جدول و اعداد برای نوشتن و دیدن روی A3/A2 کاملاً تمیز هستند."
        : "متون مناسبت‌ها روی A3/A2 ریز می‌شوند. برای چاپ سیاه‌وسفید کم‌مصرف، فونت IBM Plex یا طرح کارت‌های ۱۲ ماه خواناتر است.";
    if (layoutKey !== "annual-table") {
      fixBtn.hidden = false;
      fixBtn.textContent = "تغییر به کارت‌های ۱۲ ماه (بسیار خواناتر)";
      fixBtn.onclick = () => applyPosterLayout("monthly-cards", true);
    }
  } else {
    box.dataset.level = "warn";
    titleEl.textContent = "هشدار: متن‌های جدول ۳۱ستونه در A4 ریز می‌شوند";
    descEl.textContent = `در این ابعاد عرض هر روز تنها ${cellW.toFixed(1)} میلی‌متر است. برای حفظ کیفیت چاپ ارزان A4، از «کارت‌های ۱۲ ماه» استفاده کنید.`;
    fixBtn.hidden = false;
    fixBtn.textContent = "تغییر سریع به کارت‌های ۱۲ ماه";
    fixBtn.onclick = () => applyPosterLayout("monthly-cards", true);
  }
}

function applyPrintOptions() {
  document.body.classList.toggle("opt-ink-boost", printOpts.inkBoost);
  document.body.classList.toggle("opt-print-legend", printOpts.printLegend);
  document.body.classList.toggle("opt-crop-marks", printOpts.cropMarks);
  document.body.classList.toggle("opt-note-lines", printOpts.noteLines);

  const elInk = document.getElementById("optInkBoost");
  const elLeg = document.getElementById("optPrintLegend");
  const elCrop = document.getElementById("optCropMarks");
  const elNote = document.getElementById("optNoteLines");
  if (elInk) elInk.checked = printOpts.inkBoost;
  if (elLeg) elLeg.checked = printOpts.printLegend;
  if (elCrop) elCrop.checked = printOpts.cropMarks;
  if (elNote) elNote.checked = printOpts.noteLines;

  updatePrintPageStyle(document.body.dataset.printSize || "poster");
  fitSheet();
}

function updatePrintSize(size, persist = true) {
  const safe = PAPER_SIZES[size] ? size : "poster";
  document.body.dataset.printSize = safe;
  if (persist) writeLocal(STORAGE_PRINT_SIZE, safe);

  const dim = document.getElementById("sizeDim");
  if (dim) dim.textContent = PAPER_SIZES[safe].label;

  for (const option of document.querySelectorAll("[data-print-size]")) {
    if (option.tagName !== "BUTTON") continue;
    const active = option.dataset.printSize === safe;
    option.classList.toggle("is-active", active);
    option.setAttribute("aria-pressed", String(active));
  }

  updatePrintPageStyle(safe);
}

function updatePrintPageStyle(size) {
  const meta = PAPER_SIZES[size] || PAPER_SIZES.poster;
  const layoutKey = document.body.dataset.posterLayout || "classic-grid";
  const layout = POSTER_LAYOUTS[layoutKey] || POSTER_LAYOUTS["classic-grid"];
  // Reserve subtle bleed margin when crop marks are active so trim lines are never cut off
  const marginMm = printOpts.cropMarks ? 12 : 0;
  const usableW = Math.max(100, meta.w - marginMm * 2);
  const usableH = Math.max(100, meta.h - marginMm * 2);
  const scale = Math.min(usableW / layout.baseW, usableH / layout.baseH);

  document.documentElement.style.setProperty("--base-sheet-w", `${layout.baseW}mm`);
  document.documentElement.style.setProperty("--base-sheet-h", `${layout.baseH}mm`);
  document.documentElement.style.setProperty("--print-page-width", `${meta.w}mm`);
  document.documentElement.style.setProperty("--print-page-height", `${meta.h}mm`);
  document.documentElement.style.setProperty("--print-scale", scale.toFixed(5));

  let style = document.getElementById("dynamicPrintPage");
  if (!style) {
    style = document.createElement("style");
    style.id = "dynamicPrintPage";
    document.head.append(style);
  }
  style.textContent = `@page { size: ${meta.w}mm ${meta.h}mm; margin: 0; }`;
  updateQualityAdvisor();
}

function applyUiTheme(theme) {
  const safe = theme === "light" ? "light" : "dark";
  document.body.dataset.uiTheme = safe;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", safe === "light" ? "#e9eef4" : "#080b12");
  writeLocal(STORAGE_UI_THEME, safe);
}

function openStudioDrawer() {
  const el = document.getElementById("studioModal");
  if (!el) return;
  el.hidden = false;
  document.getElementById("studioBtn")?.setAttribute("aria-expanded", "true");
  document.getElementById("studioClose")?.focus();
}

function closeStudioDrawer() {
  const el = document.getElementById("studioModal");
  if (!el) return;
  el.hidden = true;
  document.getElementById("studioBtn")?.setAttribute("aria-expanded", "false");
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

  const bleedFactor = printOpts.cropMarks ? 0.96 : 1;
  const fitScale = Math.min(1, (availableWidth * bleedFactor) / baseSheetW);
  const scale = fitScale * zoomMultiplier;

  const scaledSheetW = Math.round(baseSheetW * scale);
  const scaledSheetH = Math.round(baseSheetH * scale);

  document.documentElement.style.setProperty("--sheet-scale", String(scale));
  wrap.style.width = `${scaledSheetW}px`;
  wrap.style.height = `${scaledSheetH}px`;

  const layoutKey = document.body.dataset.posterLayout || "classic-grid";
  const layout = POSTER_LAYOUTS[layoutKey] || POSTER_LAYOUTS["classic-grid"];
  const isNativeMatch = Math.abs(paper.w / paper.h - layout.baseW / layout.baseH) < 0.03;

  if (isNativeMatch && !printOpts.cropMarks) {
    paperMat.style.width = `${scaledSheetW}px`;
    paperMat.style.height = `${scaledSheetH}px`;
  } else {
    const extraPad = printOpts.cropMarks ? 28 : 0;
    const matW = scaledSheetW + extraPad;
    const matH = Math.max(scaledSheetH + extraPad, Math.round(matW * aspect));
    paperMat.style.width = `${matW}px`;
    paperMat.style.height = `${matH}px`;
  }
}

/* === Calendar Data & Rendering === */
async function loadCalendarData() {
  if (window.CALENDAR_1405_DATA) return window.CALENDAR_1405_DATA;
  const response = await fetch("./events-1405.json", { cache: "no-cache" });
  if (!response.ok) throw new Error(`Cannot load events-1405.json: HTTP ${response.status}`);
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

/* === Render Synced φPlanner Panel inside Day Detail Drawer === */
function renderPlannerDrawerSection(day) {
  const sync = window.phiPlannerSync;
  const signedOutBox = document.getElementById("plannerSignedOutBox");
  const contentBox = document.getElementById("plannerContentBox");
  const sourcePill = document.getElementById("plannerSourcePill");
  const summaryRow = document.getElementById("plannerSummaryRow");
  const dlWrap = document.getElementById("plannerDeadlinesWrap");
  const dlList = document.getElementById("plannerDeadlinesList");
  const evList = document.getElementById("plannerEventsList");
  const tkWrap = document.getElementById("plannerTasksWrap");
  const tkList = document.getElementById("plannerTasksList");
  const openLink = document.getElementById("openInPlannerLink");
  if (!sync || !signedOutBox || !contentBox || !evList) return;

  const snap = sync.getSnapshot();
  if (!snap.session) {
    signedOutBox.hidden = false;
    contentBox.hidden = true;
    if (sourcePill) sourcePill.hidden = true;
    return;
  }

  signedOutBox.hidden = true;
  contentBox.hidden = false;

  const dayData = sync.getDayData(day);
  if (openLink) openLink.href = `${snap.plannerUrl}/?date=${encodeURIComponent(dayData.isoDate)}`;

  if (sourcePill) {
    if (!dayData.hasState) {
      sourcePill.hidden = true;
    } else {
      sourcePill.hidden = false;
      sourcePill.textContent =
        dayData.source === "week"
          ? "برنامه اختصاصی هفته"
          : dayData.source === "template"
            ? "الگوی هفتگی ثابت"
            : "بدون قالب";
      sourcePill.classList.toggle("is-week", dayData.source === "week");
    }
  }

  if (summaryRow) {
    summaryRow.textContent = "";
    const pills = [
      { label: "جلسات", value: `${dayData.events.length}` },
      { label: "مجموع زمان", value: formatDurationFa(dayData.totalMinutes) },
      { label: "موعدها", value: `${dayData.deadlines.filter((d) => d.status !== "done").length}` },
    ];
    if (dayData.focusMinutes > 0) {
      pills.push({ label: "تمرکز ثبت‌شده", value: formatDurationFa(dayData.focusMinutes) });
    }
    for (const p of pills) {
      const chip = element("div", "planner-kpi-mini");
      chip.append(element("span", "", p.label), element("strong", "", p.value));
      summaryRow.append(chip);
    }
  }

  if (dlWrap && dlList) {
    dlList.textContent = "";
    dlWrap.hidden = dayData.deadlines.length === 0;
    for (const dl of dayData.deadlines) {
      const li = element("li", `planner-check-item${dl.status === "done" ? " is-done" : ""}`);
      const cb = element("input", "planner-checkbox");
      cb.type = "checkbox";
      cb.checked = dl.status === "done";
      cb.setAttribute("aria-label", `تکمیل موعد ${dl.title}`);
      cb.addEventListener("change", async () => {
        try {
          await sync.toggleDeadlineStatus(dl.id);
          showToast("وضعیت موعد در φPlanner همگام شد.");
        } catch (err) {
          cb.checked = !cb.checked;
          showToast(err instanceof Error ? err.message : "خطا در ذخیره", true);
        }
      });

      const body = element("div", "planner-item-body");
      const titleRow = element("div", "planner-item-title-row");
      const badge = element("span", "planner-type-tag", dl.typeLabel);
      badge.style.setProperty("--tag-c", dl.typeColor);
      titleRow.append(element("strong", "", dl.title), badge);
      body.append(titleRow);
      if (dl.dueTime || dl.note) {
        const meta = [dl.dueTime ? `ساعت ${dl.dueTime}` : "", dl.note || ""].filter(Boolean).join(" · ");
        body.append(element("small", "", meta));
      }
      li.append(cb, body);
      dlList.append(li);
    }
  }

  evList.textContent = "";
  if (!dayData.hasState) {
    evList.append(
      element(
        "li",
        "planner-empty-line",
        snap.status === "syncing"
          ? "در حال دریافت برنامه از φPlanner..."
          : "هنوز برنامه‌ای روی حساب φPlanner شما ذخیره نشده است.",
      ),
    );
  } else if (dayData.events.length === 0) {
    evList.append(element("li", "planner-empty-line", "برای این روز جلسه‌ای در φPlanner ثبت نشده است."));
  } else {
    for (const ev of dayData.events) {
      const li = element("li", "planner-ev-card");
      li.style.setProperty("--ev-c", ev.categoryColor);
      const timeCol = element("div", "planner-ev-time");
      timeCol.setAttribute("dir", "ltr");
      timeCol.append(element("strong", "", ev.start), element("span", "", ev.end));

      const main = element("div", "planner-ev-main");
      main.append(element("strong", "", ev.title));
      const metaParts = [];
      if (ev.categoryLabel) metaParts.push(ev.categoryLabel);
      if (ev.location) metaParts.push(ev.location);
      if (ev.durationMinutes > 0) metaParts.push(formatDurationFa(ev.durationMinutes));
      if (metaParts.length > 0) main.append(element("small", "", metaParts.join(" · ")));
      if (ev.note) main.append(element("p", "planner-ev-note", ev.note));
      li.append(timeCol, main);
      evList.append(li);
    }
  }

  if (tkWrap && tkList) {
    tkList.textContent = "";
    tkWrap.hidden = dayData.tasks.length === 0;
    for (const tk of dayData.tasks) {
      const li = element("li", `planner-check-item${tk.status === "done" ? " is-done" : ""}`);
      const cb = element("input", "planner-checkbox");
      cb.type = "checkbox";
      cb.checked = tk.status === "done";
      cb.setAttribute("aria-label", `تکمیل کار ${tk.title}`);
      cb.addEventListener("change", async () => {
        try {
          await sync.toggleTaskStatus(tk.id);
          showToast("وضعیت کار در φPlanner همگام شد.");
        } catch (err) {
          cb.checked = !cb.checked;
          showToast(err instanceof Error ? err.message : "خطا در ذخیره", true);
        }
      });

      const body = element("div", "planner-item-body");
      body.append(element("strong", "", tk.title));
      const meta = [
        tk.categoryLabel || "",
        tk.estimatedMinutes ? `${tk.estimatedMinutes} دقیقه` : "",
        tk.priority === "high" ? "اولویت بالا" : tk.priority === "low" ? "اولویت کم" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      if (meta) body.append(element("small", "", meta));
      li.append(cb, body);
      tkList.append(li);
    }
  }
}

function openDayModal(day, isToday) {
  selectedDay = day;
  const backdrop = document.getElementById("dayModal");
  const title = document.getElementById("dayModalTitle");
  const sub = document.getElementById("dayModalSub");
  const badges = document.getElementById("dayModalBadges");
  const eventsList = document.getElementById("dayModalEvents");
  if (!backdrop || !title || !sub || !badges || !eventsList) return;

  title.textContent = `${day.weekday.name}، ${toFa(day.solar.day)} ${day.solar.month_name} ${toFa(day.solar.year)}`;
  sub.textContent = `${toFa(day.hijri.day)} ${day.hijri.month_name} ${toFa(day.hijri.year)}  ·  ${day.gregorian.day} ${gregorianMonths[day.gregorian.month]} ${day.gregorian.year}`;

  badges.textContent = "";
  if (isToday) badges.append(element("span", "day-modal-badge is-today", "امروز"));
  if (day.is_holiday) {
    badges.append(element("span", "day-modal-badge is-holiday", "تعطیل رسمی"));
  } else if (day.is_friday) {
    badges.append(element("span", "day-modal-badge is-holiday", "تعطیل (جمعه)"));
  }

  eventsList.textContent = "";
  const allEvents = Array.isArray(day.display_events) ? day.display_events : [];
  if (allEvents.length === 0) {
    eventsList.append(element("li", "planner-empty-line", "مناسبت رسمی خاصی برای این روز ثبت نشده است."));
  } else {
    for (const ev of allEvents) eventsList.append(element("li", "", ev));
  }

  const qaForm = document.getElementById("quickAddForm");
  if (qaForm) qaForm.hidden = true;

  renderPlannerDrawerSection(day);

  backdrop.hidden = false;
  document.getElementById("dayModalClose")?.focus();
}

function closeDayModal() {
  const backdrop = document.getElementById("dayModal");
  if (backdrop) backdrop.hidden = true;
}

function openSyncModal() {
  const modal = document.getElementById("syncModal");
  if (!modal) return;
  updateSyncUI();
  modal.hidden = false;
  document.getElementById("syncBtn")?.setAttribute("aria-expanded", "true");
}

function closeSyncModal() {
  const modal = document.getElementById("syncModal");
  if (modal) modal.hidden = true;
  document.getElementById("syncBtn")?.setAttribute("aria-expanded", "false");
}

function refreshPosterIndicators() {
  const sync = window.phiPlannerSync;
  if (!sync) return;
  const snap = sync.getSnapshot();
  document.body.classList.toggle("print-planner-deadlines", Boolean(snap.printDeadlines && snap.session && snap.state));

  const legend = document.getElementById("syncLegend");
  if (legend) legend.hidden = !(snap.session && snap.state);

  for (const [key, cell] of dayCellElements.entries()) {
    cell.querySelector(".planner-cell-strip")?.remove();
    cell.querySelector(".planner-print-dl")?.remove();

    if (!snap.session || !snap.state) continue;
    const day = calendarDaysByKey.get(key);
    if (!day) continue;

    const data = sync.getDayData(day);
    const upcomingDl = data.deadlines.filter((d) => d.status !== "done");
    const openTasks = data.tasks.filter((t) => t.status !== "done");

    if (data.events.length > 0 || upcomingDl.length > 0 || openTasks.length > 0) {
      const strip = element("div", "planner-cell-strip");
      if (data.events.length > 0) {
        const pip = element("i", "pc-ev-pip");
        pip.title = `${data.events.length} جلسه در φPlanner`;
        strip.append(pip);
      }
      if (upcomingDl.length > 0) {
        const pip = element("i", "pc-dl-pip");
        pip.title = upcomingDl.map((d) => d.title).join("، ");
        strip.append(pip);
      }
      if (openTasks.length > 0) {
        const pip = element("i", "pc-tk-pip");
        pip.title = `${openTasks.length} کار`;
        strip.append(pip);
      }
      cell.append(strip);
    }

    if (upcomingDl.length > 0) {
      cell.append(element("div", "planner-print-dl", `● ${upcomingDl[0].title}`));
    }
  }
}

function updateSyncUI() {
  const sync = window.phiPlannerSync;
  if (!sync) return;
  const snap = sync.getSnapshot();

  const btnLabel = document.getElementById("syncBtnLabel");
  const dot = document.getElementById("syncDot");
  const unconf = document.getElementById("syncUnconfiguredBox");
  const loginForm = document.getElementById("syncLoginForm");
  const accountBox = document.getElementById("syncAccountBox");
  const emailEl = document.getElementById("syncAccountEmail");
  const livePill = document.getElementById("syncLivePill");
  const lastMeta = document.getElementById("syncLastMeta");
  const printToggleA = document.getElementById("printDeadlinesToggle");
  const printToggleB = document.getElementById("optPrintDeadlines");

  if (dot) {
    dot.className = "sync-dot";
    if (snap.status === "syncing") dot.classList.add("is-syncing");
    else if (snap.status === "error") dot.classList.add("is-error");
    else if (snap.session && snap.realtimeConnected) dot.classList.add("is-live");
    else if (snap.session) dot.classList.add("is-synced");
  }

  if (btnLabel) {
    if (!snap.session) btnLabel.textContent = "φPlanner";
    else if (snap.status === "syncing") btnLabel.textContent = "همگام‌سازی...";
    else if (snap.status === "error") btnLabel.textContent = "خطای همگام";
    else btnLabel.textContent = snap.realtimeConnected ? "همگام · زنده" : "همگام";
  }

  if (unconf) unconf.hidden = snap.configured || Boolean(snap.session);
  if (loginForm) loginForm.hidden = Boolean(snap.session) || !snap.configured;
  if (accountBox) accountBox.hidden = !snap.session;

  if (snap.session) {
    if (emailEl) emailEl.textContent = snap.session.email;
    if (livePill) {
      livePill.textContent = snap.realtimeConnected ? "زنده (WebSocket)" : snap.status === "syncing" ? "در حال دریافت..." : "متصل";
      livePill.classList.toggle("is-live", snap.realtimeConnected);
    }
    if (lastMeta) {
      if (snap.lastError) lastMeta.textContent = `خطا: ${snap.lastError}`;
      else if (snap.lastSyncedAt) {
        const dt = new Date(snap.lastSyncedAt);
        const timeStr = Number.isNaN(dt.getTime()) ? "" : dt.toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
        lastMeta.textContent = `آخرین همگام‌سازی: ${timeStr}`;
      } else {
        lastMeta.textContent = "آماده همگام‌سازی دوطرفه با φPlanner.";
      }
    }
  }

  if (printToggleA) printToggleA.checked = Boolean(snap.printDeadlines);
  if (printToggleB) printToggleB.checked = Boolean(snap.printDeadlines);

  refreshPosterIndicators();

  if (selectedDay && !document.getElementById("dayModal")?.hidden) {
    renderPlannerDrawerSection(selectedDay);
  }
}

function renderDayCell(day) {
  const key = `${Number(day.solar.year)}-${Number(day.solar.month)}-${Number(day.solar.day)}`;
  const isToday = Boolean(currentTodayKey && key === currentTodayKey);
  calendarDaysByKey.set(key, day);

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

  dayCellElements.set(key, cell);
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

function renderMonthlyCards(calendarGrid, data) {
  const groupedDays = groupDaysByMonth(data.days);

  // Top poster header strip with year meta, seasons, domain & crisp QR
  const header = element("header", "mc-header");
  const headRight = element("div", "mc-header-right");
  headRight.append(element("strong", "mc-main-title", "تقویم سال ۱۴۰۵ هجری خورشیدی"));
  const sub = element("div", "mc-main-sub");
  sub.append(element("span", "", "۱۴۴۷–۱۴۴۸ قمری"), element("span", "", "·"), element("span", "", "2026–2027 Gregorian"));
  headRight.append(sub);

  const pills = element("div", "mc-season-pills");
  for (const s of seasons) {
    const pill = element("span", "mc-season-pill");
    const dot = element("i");
    dot.style.background = s.color;
    pill.append(dot, document.createTextNode(s.fa));
    pills.append(pill);
  }

  const brand = element("div", "mc-header-brand");
  const brandCopy = element("div", "mc-brand-copy");
  brandCopy.append(element("strong", "", "C.PHICLOUD.IR"), element("span", "", "φCalendar · Vector Print"));
  const qr = element("img", "mc-qr");
  qr.src = "./qr-phicloud.svg";
  qr.alt = "QR c.phicloud.ir";
  brand.append(brandCopy, qr);

  header.append(headRight, pills, brand);

  const grid = element("div", "mc-grid");

  for (const month of data.months) {
    const monthNum = Number(month.number);
    const seasonIndex = Math.ceil(monthNum / 3);
    const monthDays = groupedDays.get(monthNum) || [];

    const card = element("article", "mc-card");
    card.dataset.season = String(seasonIndex);
    card.style.setProperty("--month-color", month.color);

    const cardHead = element("div", "mc-card-head");
    const headMain = element("div", "mc-card-head-main");
    headMain.append(
      element("span", "mc-month-num", toFa(String(monthNum).padStart(2, "0"))),
      element("strong", "mc-month-name", month.name),
    );
    const headMeta = element("div", "mc-month-meta");
    headMeta.append(
      element("span", "", rangeLabel(monthDays.map((d) => gregorianMonths[d.gregorian.month]))),
      element("span", "", rangeLabel(monthDays.map((d) => d.hijri.month_name))),
    );
    cardHead.append(headMain, headMeta);

    const wdRow = element("div", "mc-weekdays");
    WEEKDAY_NAMES.forEach((name, idx) => {
      wdRow.append(element("span", `mc-wd${idx === 6 ? " is-fri" : ""}`, name));
    });

    const daysGrid = element("div", "mc-days");
    const firstWd = monthDays.length > 0 ? Number(monthDays[0].weekday.index) : 0;

    for (let pad = 0; pad < firstWd; pad += 1) {
      daysGrid.append(element("div", "mc-day is-empty"));
    }

    for (const day of monthDays) {
      const key = `${Number(day.solar.year)}-${Number(day.solar.month)}-${Number(day.solar.day)}`;
      const isToday = Boolean(currentTodayKey && key === currentTodayKey);
      calendarDaysByKey.set(key, day);

      const cls = ["mc-day"];
      if (day.is_friday) cls.push("friday");
      if (day.is_holiday) cls.push("holiday");
      if (isToday) cls.push("is-today");

      const cell = element("div", cls.join(" "));
      cell.setAttribute("role", "button");
      cell.setAttribute("tabindex", "0");
      cell.setAttribute("aria-label", `${day.solar.label}${isToday ? " (امروز)" : ""}`);
      if (isToday) {
        const label = document.getElementById("todayLabel");
        if (label) label.textContent = `امروز: ${toFa(day.solar.day)} ${day.solar.month_name} ${toFa(day.solar.year)}`;
      }

      const top = element("div", "mc-day-top");
      top.append(element("span", "mc-solar", toFa(day.solar.day)));
      if (Array.isArray(day.display_events) && day.display_events.length > 0) {
        top.append(element("i", "mc-ev-dot"));
      }

      const subRow = element("div", "mc-day-sub");
      subRow.append(
        element("span", "mc-sub-h", toFa(day.hijri.day)),
        element("span", "mc-sub-g", String(day.gregorian.day)),
      );

      cell.append(top, subRow);
      cell.addEventListener("click", () => openDayModal(day, isToday));
      cell.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openDayModal(day, isToday);
        }
      });

      dayCellElements.set(key, cell);
      daysGrid.append(cell);
    }

    const totalCells = firstWd + monthDays.length;
    for (let pad = totalCells; pad < 42; pad += 1) {
      daysGrid.append(element("div", "mc-day is-empty"));
    }

    // Footer: all official holidays (zero truncation), or top key occasions if 0 holidays
    const footer = element("div", "mc-card-footer");
    const holidays = monthDays.filter((d) => d.is_holiday);
    const listWrap = element("div", "mc-foot-list");
    if (holidays.length > 0) {
      footer.append(element("span", "mc-foot-label", "تعطیلات رسمی این ماه"));
      for (const hd of holidays) {
        const item = element("span", "mc-foot-item is-hol");
        const ev = (hd.display_events && hd.display_events[0]) || "تعطیل رسمی";
        item.append(element("strong", "", `${toFa(hd.solar.day)}: `), document.createTextNode(ev));
        listWrap.append(item);
      }
    } else {
      footer.append(element("span", "mc-foot-label", "مناسبت‌های شاخص"));
      const notable = monthDays.filter((d) => Array.isArray(d.display_events) && d.display_events.length > 0).slice(0, 5);
      for (const nd of notable) {
        const item = element("span", "mc-foot-item");
        item.append(element("strong", "", `${toFa(nd.solar.day)}: `), document.createTextNode(nd.display_events[0]));
        listWrap.append(item);
      }
    }
    footer.append(listWrap);

    card.append(cardHead, wdRow, daysGrid, footer);
    grid.append(card);
  }

  calendarGrid.append(header, grid);
}

function renderAnnualGrid(calendarGrid, data) {
  const dayColumns = Number(data.layout.day_columns);
  const groupedDays = groupDaysByMonth(data.days);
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

function renderReadableAnnual(calendarGrid, data) {
  const groupedDays = groupDaysByMonth(data.days);
  const dayColumns = Number(data.layout.day_columns);

  // Built-in clean top header with theme-aware legend & brand
  const header = element("header", "ra-header");
  const titleWrap = element("div", "ra-header-title");
  titleWrap.append(
    element("strong", "", "تقویم سال ۱۴۰۵ هجری خورشیدی"),
    element("span", "", "۱۴۴۷–۱۴۴۸ قمری  ·  2026–2027"),
  );

  const legend = element("div", "ra-legend");
  const legItems = [
    ["is-reg", "روز عادی"],
    ["is-fri", "جمعه"],
    ["is-hol", "تعطیل رسمی"],
    ["is-both", "جمعه و تعطیل رسمی"],
  ];
  for (const [cls, text] of legItems) {
    const item = element("span", "ra-leg-item");
    item.append(element("i", `ra-leg-sw ${cls}`), document.createTextNode(text));
    legend.append(item);
  }

  const hBrand = element("div", "ra-header-brand");
  hBrand.setAttribute("dir", "ltr");
  hBrand.append(element("strong", "", "C.PHICLOUD.IR"), element("span", "", "φCalendar · Vector"));

  header.append(titleWrap, legend, hBrand);

  const body = element("div", "ra-body");

  // Merged left column for short months 7–12 (slot 31) with crisp QR & years
  const merged = element("aside", "ra-merged-brand");
  const years = element("div", "ra-mb-years");
  years.append(
    element("strong", "", "۱۴۰۵"),
    element("span", "", "2026–2027"),
    element("span", "", "۱۴۴۷–۱۴۴۸"),
  );
  const siteWord = element("div", "ra-mb-site");
  for (const ch of "C.PHICLOUD.IR") {
    siteWord.append(element("span", "", ch));
  }
  const qr = element("img", "ra-mb-qr");
  qr.src = "./qr-phicloud.svg";
  qr.alt = "QR c.phicloud.ir";
  merged.append(years, siteWord, qr);
  body.append(merged);

  for (const month of data.months) {
    const monthNum = Number(month.number);
    const seasonIndex = Math.ceil(monthNum / 3);
    const seasonMeta = seasons[seasonIndex - 1];
    const monthDays = groupedDays.get(monthNum) || [];
    const dayMap = new Map(monthDays.map((d) => [Number(d.solar.day), d]));

    const row = element("article", "ra-row");
    row.dataset.season = String(seasonIndex);
    row.style.setProperty("--month-color", month.color);

    const dayGrid = element("div", "ra-day-grid");
    for (let slot = 1; slot <= dayColumns; slot += 1) {
      const day = dayMap.get(slot);
      if (!day) {
        dayGrid.append(element("div", "ra-day is-empty"));
        continue;
      }

      const key = `${Number(day.solar.year)}-${Number(day.solar.month)}-${Number(day.solar.day)}`;
      const isToday = Boolean(currentTodayKey && key === currentTodayKey);
      calendarDaysByKey.set(key, day);

      const cls = ["ra-day"];
      if (day.is_friday) cls.push("friday");
      if (day.is_holiday) cls.push("holiday");
      if (isToday) cls.push("is-today");

      const cell = element("div", cls.join(" "));
      cell.setAttribute("role", "button");
      cell.setAttribute("tabindex", "0");
      cell.setAttribute("aria-label", `${day.solar.label}${isToday ? " (امروز)" : ""}`);
      if (isToday) {
        const label = document.getElementById("todayLabel");
        if (label) label.textContent = `امروز: ${toFa(day.solar.day)} ${day.solar.month_name} ${toFa(day.solar.year)}`;
      }

      // Row 1: Giant Solar Number + Weekday / Status Pill
      const top = element("div", "ra-day-top");
      top.append(element("span", "ra-num", toFa(day.solar.day)));
      const meta = element("div", "ra-top-meta");
      meta.append(element("span", "ra-wd", day.weekday.name));
      if (day.is_holiday) {
        meta.append(element("span", "ra-badge", "تعطیل رسمی"));
      } else if (day.is_friday) {
        meta.append(element("span", "ra-badge is-fri", "جمعه"));
      }
      top.append(meta);

      // Row 2: Full-width compact Hijri + Short Gregorian bar (zero collision!)
      const dateBar = element("div", "ra-date-bar");
      dateBar.append(
        element("span", "ra-h", `${toFa(day.hijri.day)} ${day.hijri.month_name}`),
        element("span", "ra-g", `${day.gregorian.day} ${gregorianShortMonths[day.gregorian.month]}`),
      );

      // Row 3: Full-width spacious occasions body
      const evBox = element("div", "ra-events");
      for (const ev of (day.display_events || []).slice(0, 3)) {
        evBox.append(element("span", "ra-ev-line", ev));
      }

      cell.append(top, dateBar, evBox);
      cell.addEventListener("click", () => openDayModal(day, isToday));
      cell.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openDayModal(day, isToday);
        }
      });

      dayCellElements.set(key, cell);
      dayGrid.append(cell);
    }

    // Compact right-hand month header panel (42mm)
    const mPanel = element("aside", "ra-month-panel");
    const mHead = element("div", "ra-month-head");
    mHead.append(
      element("span", "", toFa(String(monthNum).padStart(2, "0"))),
      element("span", "ra-season-chip", seasonMeta ? seasonMeta.fa : ""),
    );
    const mRanges = element("div", "ra-month-ranges");
    mRanges.append(
      element("span", "ra-mg", rangeLabel(monthDays.map((d) => gregorianShortMonths[d.gregorian.month]))),
      element("span", "", rangeLabel(monthDays.map((d) => d.hijri.month_name))),
    );
    mPanel.append(
      mHead,
      element("strong", "ra-month-name", month.name),
      element("span", "ra-month-latin", month.latin),
      mRanges,
    );

    row.append(dayGrid, mPanel);
    body.append(row);
  }

  calendarGrid.append(header, body);
}

function renderCalendar(data) {
  const calendarGrid = document.getElementById("calendarGrid");
  if (!calendarGrid) return;
  const layoutKey = document.body.dataset.posterLayout || "classic-grid";
  const layout = POSTER_LAYOUTS[layoutKey] || POSTER_LAYOUTS["classic-grid"];

  calendarDaysByKey.clear();
  dayCellElements.clear();
  calendarGrid.textContent = "";

  if (layout.domMode === "cards") {
    renderMonthlyCards(calendarGrid, data);
    renderedDomMode = "cards";
  } else if (layout.domMode === "readable") {
    renderReadableAnnual(calendarGrid, data);
    renderedDomMode = "readable";
  } else {
    renderAnnualGrid(calendarGrid, data);
    renderedDomMode = "grid";
  }
}

function wireSyncEvents() {
  const sync = window.phiPlannerSync;
  if (!sync) return;

  sync.subscribe(() => updateSyncUI());
  void sync.init();

  document.getElementById("syncBtn")?.addEventListener("click", openSyncModal);
  document.getElementById("drawerConnectBtn")?.addEventListener("click", openSyncModal);
  document.getElementById("syncModalClose")?.addEventListener("click", closeSyncModal);
  document.getElementById("syncModal")?.addEventListener("click", (e) => {
    if (e.target.id === "syncModal") closeSyncModal();
  });

  document.getElementById("syncLoginForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("syncEmailInput")?.value || "";
    const password = document.getElementById("syncPassInput")?.value || "";
    const errBox = document.getElementById("syncLoginError");
    const submitBtn = document.getElementById("syncEmailSubmitBtn");
    if (errBox) errBox.hidden = true;
    if (submitBtn) submitBtn.disabled = true;
    try {
      await sync.signInWithEmail(email, password);
      showToast("اتصال زنده با φPlanner برقرار شد.");
      closeSyncModal();
    } catch (err) {
      if (errBox) {
        errBox.textContent = err instanceof Error ? err.message : "خطا در ورود";
        errBox.hidden = false;
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  document.getElementById("syncGoogleBtn")?.addEventListener("click", () => {
    try {
      sync.signInWithGoogle();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "خطا در ورود با گوگل", true);
    }
  });

  document.getElementById("syncRefreshBtn")?.addEventListener("click", async () => {
    await sync.pull();
    showToast("برنامه به‌روزرسانی شد.");
  });

  const handlePrintDlToggle = (checked) => {
    sync.setPrintDeadlines(Boolean(checked));
    showToast(checked ? "نمایش موعدهای φPlanner روی چاپ فعال شد." : "موعدها از چاپ پنهان شدند.");
  };

  document.getElementById("printDeadlinesToggle")?.addEventListener("change", (e) => handlePrintDlToggle(e.target.checked));
  document.getElementById("optPrintDeadlines")?.addEventListener("change", (e) => handlePrintDlToggle(e.target.checked));

  document.getElementById("syncSignOutBtn")?.addEventListener("click", () => {
    sync.signOut();
    showToast("از حساب φPlanner خارج شدید.");
  });

  // Quick Add inside Day Drawer
  const qaToggle = document.getElementById("quickAddToggle");
  const qaForm = document.getElementById("quickAddForm");
  const qaDeadlineFields = document.getElementById("qaDeadlineFields");
  const qaTaskFields = document.getElementById("qaTaskFields");

  qaToggle?.addEventListener("click", () => {
    if (!qaForm) return;
    qaForm.hidden = !qaForm.hidden;
    if (!qaForm.hidden) document.getElementById("qaTitleInput")?.focus();
  });

  document.getElementById("qaCancelBtn")?.addEventListener("click", () => {
    if (qaForm) qaForm.hidden = true;
  });

  for (const btn of document.querySelectorAll(".qa-type-btn")) {
    btn.addEventListener("click", () => {
      quickAddType = btn.dataset.qaType === "task" ? "task" : "deadline";
      for (const b of document.querySelectorAll(".qa-type-btn")) {
        b.classList.toggle("is-active", b === btn);
      }
      if (qaDeadlineFields) qaDeadlineFields.hidden = quickAddType !== "deadline";
      if (qaTaskFields) qaTaskFields.hidden = quickAddType !== "task";
    });
  }

  qaForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!selectedDay) return;
    const title = document.getElementById("qaTitleInput")?.value || "";
    const submitBtn = document.getElementById("qaSubmitBtn");
    const dayData = sync.getDayData(selectedDay);
    if (submitBtn) submitBtn.disabled = true;
    try {
      if (quickAddType === "deadline") {
        const dueTime = document.getElementById("qaTimeInput")?.value || "";
        const kind = document.getElementById("qaKindSelect")?.value || "other";
        await sync.quickAddDeadline({ title, dueDate: dayData.isoDate, dueTime, kind });
        showToast("موعد جدید در φPlanner ثبت شد.");
      } else {
        const estimatedMinutes = document.getElementById("qaMinutesInput")?.value || 45;
        const priority = document.getElementById("qaPrioritySelect")?.value || "medium";
        await sync.quickAddTask({ title, dueDate: dayData.isoDate, estimatedMinutes, priority });
        showToast("کار جدید در φPlanner ثبت شد.");
      }
      const titleInput = document.getElementById("qaTitleInput");
      if (titleInput) titleInput.value = "";
      qaForm.hidden = true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : "خطا در ذخیره", true);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function wireStudioEvents() {
  document.getElementById("studioBtn")?.addEventListener("click", openStudioDrawer);
  document.getElementById("studioClose")?.addEventListener("click", closeStudioDrawer);
  document.getElementById("studioModal")?.addEventListener("click", (e) => {
    if (e.target.id === "studioModal") closeStudioDrawer();
  });

  for (const btn of document.querySelectorAll("[data-poster-theme]")) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.posterTheme;
      applyPosterTheme(next, true);
      if (next === "bw-pro") {
        showToast("تم سیاه‌وسفید کم‌مصرف فعال شد — تمام تفاوت‌ها با هاشور و کنتراست حفظ می‌شوند.");
      }
    });
  }

  for (const btn of document.querySelectorAll("[data-poster-font]")) {
    btn.addEventListener("click", () => {
      applyPosterFont(btn.dataset.posterFont, true);
    });
  }

  for (const btn of document.querySelectorAll("[data-poster-layout]")) {
    btn.addEventListener("click", () => {
      applyPosterLayout(btn.dataset.posterLayout, true);
    });
  }

  document.getElementById("optTextScale")?.addEventListener("input", (e) => {
    applyTextScale(e.target.value, true);
  });

  for (const btn of document.querySelectorAll("[data-cell-spacing]")) {
    btn.addEventListener("click", () => {
      applyCellSpacing(btn.dataset.cellSpacing, true);
    });
  }

  document.getElementById("resetTypographyBtn")?.addEventListener("click", () => {
    applyTextScale(1, true);
    applyCellSpacing("normal", true);
    showToast("اندازه متن و فاصله‌ها به حالت استاندارد بازگشت.");
  });

  for (const option of document.querySelectorAll("[data-print-size]")) {
    if (option.tagName !== "BUTTON") continue;
    option.addEventListener("click", () => {
      updatePrintSize(option.dataset.printSize, true);
      fitSheet();
    });
  }

  const bindToggle = (id, key) => {
    document.getElementById(id)?.addEventListener("change", (e) => {
      printOpts[key] = Boolean(e.target.checked);
      savePrintOpts();
      applyPrintOptions();
    });
  };

  bindToggle("optInkBoost", "inkBoost");
  bindToggle("optPrintLegend", "printLegend");
  bindToggle("optCropMarks", "cropMarks");
  bindToggle("optNoteLines", "noteLines");

  document.getElementById("studioPrintCurrentBtn")?.addEventListener("click", () => {
    closeStudioDrawer();
    window.setTimeout(() => window.print(), 80);
  });

  // Smart one-click preset: picks bw-pro + IBM Plex + ideal layout for current paper size
  document.getElementById("studioSmartBwBtn")?.addEventListener("click", () => {
    const sizeKey = document.body.dataset.printSize || "poster";
    const idealLayout = sizeKey === "a4" || sizeKey === "a3" || sizeKey === "a2" ? "monthly-cards" : "readable-annual";
    applyPosterTheme("bw-pro", true);
    applyPosterFont("plex", true);
    applyPosterLayout(idealLayout, true);
    printOpts.inkBoost = true;
    printOpts.printLegend = false;
    savePrintOpts();
    applyPrintOptions();
    showToast(
      idealLayout === "monthly-cards"
        ? "ترکیب بهینه سیاه‌وسفید (کارت‌های ۱۲ ماه + IBM Plex) فعال شد."
        : "ترکیب بهینه سیاه‌وسفید (بازطراحی بزرگ‌خوان + IBM Plex) فعال شد.",
    );
  });

  // Quick toner-saving B&W print preserving user's chosen layout & font
  document.getElementById("studioPrintBwBtn")?.addEventListener("click", () => {
    const curLayout = document.body.dataset.posterLayout || "classic-grid";
    applyPosterTheme("bw-pro", true);
    printOpts.inkBoost = true;
    printOpts.printLegend = curLayout !== "monthly-cards" && curLayout !== "readable-annual";
    savePrintOpts();
    applyPrintOptions();
    closeStudioDrawer();
    window.setTimeout(() => window.print(), 120);
  });
}

async function init() {
  applyUiTheme(readLocal(STORAGE_UI_THEME, "dark"));
  loadPrintOpts();
  applyPosterTheme(readLocal(STORAGE_POSTER_THEME, "classic"), false);
  applyPosterFont(readLocal(STORAGE_POSTER_FONT, "vazirmatn"), false);
  applyPosterLayout(readLocal(STORAGE_POSTER_LAYOUT, "classic-grid"), false);
  applyTextScale(readLocal(STORAGE_TEXT_SCALE, "1"), false);
  applyCellSpacing(readLocal(STORAGE_CELL_SPACING, "normal"), false);
  currentTodayKey = detectTodaySolarKey();

  const data = await loadCalendarData();
  cachedCalendarData = data;
  renderCalendar(data);
  updatePrintSize(readLocal(STORAGE_PRINT_SIZE, "poster"), false);
  applyPrintOptions();
  fitSheet();
  wireStudioEvents();
  wireSyncEvents();

  document.getElementById("todayJumpBtn")?.addEventListener("click", () => {
    const today = currentTodayKey ? calendarDaysByKey.get(currentTodayKey) : null;
    if (today) openDayModal(today, true);
    else showToast("تاریخ امروز خارج از سال ۱۴۰۵ است.", true);
  });

  document.getElementById("printButton").addEventListener("click", () => window.print());
  document.getElementById("themeToggleBtn").addEventListener("click", () => {
    applyUiTheme(document.body.dataset.uiTheme === "dark" ? "light" : "dark");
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

  document.getElementById("dayModalClose").addEventListener("click", closeDayModal);
  document.getElementById("dayModal").addEventListener("click", (e) => {
    if (e.target.id === "dayModal") closeDayModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeDayModal();
      closeStudioDrawer();
      closeSyncModal();
    }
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
