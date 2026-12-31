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

const POSTER_THEMES = {
  classic: { label: "رنگی کلاسیک" },
  "bw-pro": { label: "سیاه‌وسفید حرفه‌ای" },
  "bw-bold": { label: "سیاه‌وسفید پوستری" },
  ocean: { label: "اقیانوس φ Cloud" },
  warm: { label: "گرم و مینیمال" },
};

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

const BASE_POSTER_W_MM = 930;
const BASE_POSTER_H_MM = 500;

const STORAGE_UI_THEME = "phicloud_theme";
const STORAGE_POSTER_THEME = "phi_calendar.v1.poster_theme";
const STORAGE_PRINT_SIZE = "phi_calendar.v1.print_size";
const STORAGE_PRINT_OPTS = "phi_calendar.v1.print_opts";

let zoomMultiplier = 1;
let currentTodayKey = "";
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
  // Reserve subtle bleed margin when crop marks are active so trim lines are never cut off
  const marginMm = printOpts.cropMarks ? 12 : 0;
  const usableW = Math.max(100, meta.w - marginMm * 2);
  const usableH = Math.max(100, meta.h - marginMm * 2);
  const scale = Math.min(usableW / BASE_POSTER_W_MM, usableH / BASE_POSTER_H_MM);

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

  if (sizeKey === "poster" && !printOpts.cropMarks) {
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

function renderCalendar(data) {
  const calendarGrid = document.getElementById("calendarGrid");
  const dayColumns = Number(data.layout.day_columns);
  calendarDaysByKey.clear();
  dayCellElements.clear();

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

  // One-click toner-saving B&W print (preserves inkBoost + legend cleanly!)
  document.getElementById("studioPrintBwBtn")?.addEventListener("click", () => {
    applyPosterTheme("bw-pro", true);
    printOpts.inkBoost = true;
    printOpts.printLegend = true;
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
  currentTodayKey = detectTodaySolarKey();

  const data = await loadCalendarData();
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
