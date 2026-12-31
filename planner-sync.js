"use strict";

/**
 * φCalendar <-> φPlanner two-way Supabase Auth + REST + Realtime sync client.
 * Reads public Supabase config from /api/config (injected via Cloudflare Worker env vars)
 * so zero project credentials are committed to this public repository.
 * Enforces Supabase Row-Level Security (auth.uid() = user_id) identically to φPlanner.
 */
(function initPhiPlannerSync(global) {
  const SESSION_KEY = "phi_calendar.v1.cloud_session";
  const DEVICE_ID_KEY = "phi_calendar.v1.device_id";
  const CACHE_STATE_KEY = "phi_calendar.v1.cached_snapshot";
  const PRINT_DL_KEY = "phi_calendar.v1.print_deadlines";

  function uuid() {
    if (global.crypto && typeof global.crypto.randomUUID === "function") {
      return global.crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
      const r = (Math.random() * 16) | 0;
      const v = ch === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function getDeviceId() {
    try {
      const existing = global.localStorage.getItem(DEVICE_ID_KEY);
      if (existing) return existing;
      const next = uuid();
      global.localStorage.setItem(DEVICE_ID_KEY, next);
      return next;
    } catch {
      return "cal-web-ephemeral";
    }
  }

  function readJson(key) {
    try {
      const raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function writeJson(key, value) {
    try {
      if (value === null || value === undefined) {
        global.localStorage.removeItem(key);
      } else {
        global.localStorage.setItem(key, JSON.stringify(value));
      }
    } catch {
      // Ignore storage quota/access errors
    }
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function toIsoDate(y, m, d) {
    return `${String(y).padStart(4, "0")}-${pad2(m)}-${pad2(d)}`;
  }

  function localIsoFromTimestamp(ts) {
    if (!ts) return "";
    const dt = new Date(ts);
    if (Number.isNaN(dt.getTime())) return "";
    return toIsoDate(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  }

  function parseIsoLocal(iso) {
    const [y, m, d] = String(iso || "").split("-").map(Number);
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
    return new Date(y, m - 1, d);
  }

  function getWeekStartDateKey(weekStart, isoDate) {
    const date = parseIsoLocal(isoDate);
    if (!date) return isoDate;
    const canonicalDay = (date.getDay() + 1) % 7; // 0=Sat .. 6=Fri
    const offset = (canonicalDay - weekStart + 7) % 7;
    date.setDate(date.getDate() - offset);
    return toIsoDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
  }

  function timeToMinutes(hhmm) {
    const [h, m] = String(hhmm || "0:0").split(":").map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
    return h * 60 + m;
  }

  function eventDurationMinutes(ev) {
    return Math.max(0, timeToMinutes(ev.end) - timeToMinutes(ev.start));
  }

  function toWsUrl(httpUrl, anonKey) {
    const wsBase = httpUrl.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:");
    return `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(anonKey)}&vsn=1.0.0`;
  }

  async function parseError(res, fallback) {
    try {
      const data = await res.json();
      return data.error_description || data.msg || data.message || `${fallback} (${res.status})`;
    } catch {
      return `${fallback} (${res.status})`;
    }
  }

  class PhiPlannerSyncClient {
    constructor() {
      this.config = null;
      this.session = readJson(SESSION_KEY);
      this.cached = readJson(CACHE_STATE_KEY);
      this.state = this.cached && this.cached.state ? this.cached.state : null;
      this.lastSyncedAt = this.cached ? this.cached.updatedAt || null : null;
      this.status = this.session ? "syncing" : "signed_out";
      this.realtimeConnected = false;
      this.lastError = null;
      this.stopRealtime = null;
      this.listeners = new Set();
      this.printDeadlines = this.readPrintDeadlines();
    }

    readPrintDeadlines() {
      try {
        return global.localStorage.getItem(PRINT_DL_KEY) === "1";
      } catch {
        return false;
      }
    }

    setPrintDeadlines(enabled) {
      this.printDeadlines = Boolean(enabled);
      try {
        global.localStorage.setItem(PRINT_DL_KEY, this.printDeadlines ? "1" : "0");
      } catch {
        // ignore
      }
      this.emit();
    }

    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    emit() {
      const snap = this.getSnapshot();
      for (const fn of this.listeners) {
        try {
          fn(snap);
        } catch (err) {
          console.error("Sync listener error:", err);
        }
      }
    }

    getSnapshot() {
      return {
        configured: Boolean(this.config && this.config.configured),
        plannerUrl: (this.config && this.config.plannerUrl) || "https://p.phicloud.ir",
        session: this.session,
        state: this.state,
        status: this.status,
        realtimeConnected: this.realtimeConnected,
        lastSyncedAt: this.lastSyncedAt,
        lastError: this.lastError,
        printDeadlines: this.printDeadlines
      };
    }

    async loadConfig() {
      if (this.config) return this.config;
      try {
        const res = await fetch("./api/config", { cache: "no-store" });
        if (res.ok) {
          this.config = await res.json();
        } else {
          this.config = { configured: false, plannerUrl: "https://p.phicloud.ir" };
        }
      } catch {
        this.config = { configured: false, plannerUrl: "https://p.phicloud.ir" };
      }
      return this.config;
    }

    async init() {
      await this.loadConfig();

      if (this.config && this.config.configured) {
        const oauthResult = await this.consumeOAuthRedirect();
        if (oauthResult.error) {
          this.lastError = oauthResult.error;
        }
      }

      if (this.session && this.config && this.config.configured) {
        await this.pull();
        this.startRealtime();
      } else if (!this.session) {
        this.status = "signed_out";
      } else {
        this.status = "unconfigured";
      }

      global.addEventListener("online", () => {
        if (this.session && this.config && this.config.configured) {
          void this.pull();
          this.startRealtime();
        }
      });

      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && this.session && this.config && this.config.configured) {
          void this.pull();
        }
      });

      this.emit();
      return this.getSnapshot();
    }

    async consumeOAuthRedirect() {
      const rawHash = global.location.hash.replace(/^#/, "");
      if (!rawHash) return { session: null, error: null };
      const params = new URLSearchParams(rawHash);
      const oauthError = params.get("error_description") || params.get("error");
      if (oauthError) {
        global.history.replaceState(null, "", global.location.pathname + global.location.search);
        return { session: null, error: oauthError };
      }
      const accessToken = params.get("access_token");
      if (!accessToken) return { session: null, error: null };

      const refreshToken = params.get("refresh_token") || "";
      const expiresIn = Number(params.get("expires_in") || 3600);
      global.history.replaceState(null, "", global.location.pathname + global.location.search);

      try {
        const res = await fetch(`${this.config.supabaseUrl}/auth/v1/user`, {
          headers: {
            apikey: this.config.supabaseAnonKey,
            Authorization: `Bearer ${accessToken}`
          }
        });
        if (!res.ok) {
          return { session: null, error: await parseError(res, "خطا در ورود با گوگل") };
        }
        const user = await res.json();
        if (!user || !user.id) {
          return { session: null, error: "خواندن حساب کاربری ناموفق بود." };
        }
        this.session = {
          accessToken,
          refreshToken,
          userId: user.id,
          email: user.email || "google-user",
          expiresAt: Date.now() + expiresIn * 1000
        };
        writeJson(SESSION_KEY, this.session);
        return { session: this.session, error: null };
      } catch (err) {
        return { session: null, error: err instanceof Error ? err.message : "خطا در ورود با گوگل" };
      }
    }

    async ensureFreshSession() {
      if (!this.session) return null;
      if (this.session.expiresAt && this.session.expiresAt - Date.now() > 60_000) {
        return this.session;
      }
      if (!this.session.refreshToken || !this.config || !this.config.configured) {
        return this.session;
      }
      try {
        const res = await fetch(`${this.config.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
          method: "POST",
          headers: {
            apikey: this.config.supabaseAnonKey,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ refresh_token: this.session.refreshToken })
        });
        if (!res.ok) {
          if (res.status === 400 || res.status === 401) {
            this.signOut();
          }
          return null;
        }
        const data = await res.json();
        this.session = {
          accessToken: data.access_token,
          refreshToken: data.refresh_token,
          userId: (data.user && data.user.id) || this.session.userId,
          email: (data.user && data.user.email) || this.session.email,
          expiresAt: Date.now() + (data.expires_in || 3600) * 1000
        };
        writeJson(SESSION_KEY, this.session);
        return this.session;
      } catch {
        return this.session;
      }
    }

    async signInWithEmail(email, password) {
      await this.loadConfig();
      if (!this.config || !this.config.configured) {
        throw new Error("پیکربندی ابری روی سرور فعال نشده است.");
      }
      const res = await fetch(`${this.config.supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: {
          apikey: this.config.supabaseAnonKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ email: String(email).trim(), password: String(password) })
      });
      if (!res.ok) {
        throw new Error(await parseError(res, "ایمیل یا رمز عبور نامعتبر است"));
      }
      const data = await res.json();
      this.session = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        userId: data.user.id,
        email: data.user.email || email,
        expiresAt: Date.now() + (data.expires_in || 3600) * 1000
      };
      writeJson(SESSION_KEY, this.session);
      this.lastError = null;
      await this.pull();
      this.startRealtime();
      return this.session;
    }

    signInWithGoogle() {
      if (!this.config || !this.config.configured) {
        throw new Error("پیکربندی ابری روی سرور فعال نشده است.");
      }
      const redirectTo = `${global.location.origin}${global.location.pathname}`;
      const url = `${this.config.supabaseUrl}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectTo)}`;
      global.location.assign(url);
    }

    signOut() {
      if (this.stopRealtime) {
        this.stopRealtime();
        this.stopRealtime = null;
      }
      this.session = null;
      this.state = null;
      this.lastSyncedAt = null;
      this.realtimeConnected = false;
      this.lastError = null;
      this.status = "signed_out";
      writeJson(SESSION_KEY, null);
      writeJson(CACHE_STATE_KEY, null);
      this.emit();
    }

    async pull() {
      if (!this.session || !this.config || !this.config.configured) return null;
      this.status = "syncing";
      this.emit();
      try {
        const active = await this.ensureFreshSession();
        if (!active) return null;
        const url = `${this.config.supabaseUrl}/rest/v1/planner_snapshots?user_id=eq.${encodeURIComponent(active.userId)}&select=state,updated_at,client_updated_at,device_id`;
        const res = await fetch(url, {
          headers: {
            apikey: this.config.supabaseAnonKey,
            Authorization: `Bearer ${active.accessToken}`
          }
        });
        if (res.status === 401) {
          this.signOut();
          this.lastError = "نشست کاربری منقضی شد؛ دوباره وارد شوید.";
          this.emit();
          return null;
        }
        if (!res.ok) throw new Error(await parseError(res, "خطا در دریافت برنامه"));
        const rows = await res.json();
        if (Array.isArray(rows) && rows.length > 0 && rows[0].state) {
          this.state = rows[0].state;
          this.lastSyncedAt = rows[0].client_updated_at || rows[0].updated_at || new Date().toISOString();
          writeJson(CACHE_STATE_KEY, { state: this.state, updatedAt: this.lastSyncedAt });
        } else {
          this.state = null;
          this.lastSyncedAt = new Date().toISOString();
        }
        this.lastError = null;
        this.status = "synced";
        this.emit();
        return this.state;
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : "خطا در همگام‌سازی";
        this.status = "error";
        this.emit();
        return null;
      }
    }

    async push(nextState) {
      if (!this.session || !this.config || !this.config.configured) {
        throw new Error("ابتدا وارد حساب φPlanner شوید.");
      }
      const active = await this.ensureFreshSession();
      if (!active) throw new Error("نشست کاربری منقضی شده است.");

      const now = new Date().toISOString();
      const stamped = {
        ...nextState,
        settings: {
          ...(nextState.settings || {}),
          updatedAt: now
        }
      };

      this.status = "syncing";
      this.state = stamped;
      writeJson(CACHE_STATE_KEY, { state: stamped, updatedAt: now });
      this.emit();

      try {
        const res = await fetch(`${this.config.supabaseUrl}/rest/v1/planner_snapshots?on_conflict=user_id`, {
          method: "POST",
          headers: {
            apikey: this.config.supabaseAnonKey,
            Authorization: `Bearer ${active.accessToken}`,
            "Content-Type": "application/json",
            Prefer: "resolution=merge-duplicates"
          },
          body: JSON.stringify({
            user_id: active.userId,
            schema_version: stamped.schemaVersion || 4,
            state: stamped,
            client_updated_at: now,
            device_id: getDeviceId(),
            updated_at: now
          })
        });
        if (!res.ok) throw new Error(await parseError(res, "ذخیره در φPlanner ناموفق بود"));
        this.lastSyncedAt = now;
        this.lastError = null;
        this.status = "synced";
        this.emit();
        return stamped;
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : "خطا در ذخیره تغییرات";
        this.status = "error";
        this.emit();
        throw err;
      }
    }

    startRealtime() {
      if (this.stopRealtime) {
        this.stopRealtime();
        this.stopRealtime = null;
      }
      if (!this.session || !this.config || !this.config.configured || typeof WebSocket === "undefined") {
        return;
      }

      let closed = false;
      let ws = null;
      let heartbeatTimer = null;
      let reconnectTimer = null;
      let attempt = 0;
      let refCounter = 1;
      const localDevice = getDeviceId();
      const userId = this.session.userId;
      const topic = `realtime:public:planner_snapshots:user_id=eq.${userId}`;

      const clearTimers = () => {
        if (heartbeatTimer !== null) {
          global.clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (reconnectTimer !== null) {
          global.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
      };

      const scheduleReconnect = () => {
        if (closed) return;
        attempt += 1;
        const delay = Math.min(30_000, 1500 * Math.pow(1.6, attempt));
        reconnectTimer = global.setTimeout(connect, delay);
      };

      const connect = () => {
        if (closed || !this.session) return;
        try {
          ws = new WebSocket(toWsUrl(this.config.supabaseUrl, this.config.supabaseAnonKey));
        } catch {
          scheduleReconnect();
          return;
        }

        ws.onopen = () => {
          attempt = 0;
          this.realtimeConnected = true;
          this.emit();
          ws.send(
            JSON.stringify({
              topic,
              event: "phx_join",
              payload: {
                config: {
                  postgres_changes: [
                    {
                      event: "*",
                      schema: "public",
                      table: "planner_snapshots",
                      filter: `user_id=eq.${userId}`
                    }
                  ]
                },
                access_token: this.session.accessToken
              },
              ref: String(refCounter++)
            })
          );
          heartbeatTimer = global.setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  topic: "phoenix",
                  event: "heartbeat",
                  payload: {},
                  ref: String(refCounter++)
                })
              );
            }
          }, 25_000);
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(String(event.data));
            if (msg.event !== "postgres_changes") return;
            const record = msg.payload && msg.payload.data && msg.payload.data.record;
            if (!record || !record.state) return;
            if (record.device_id && record.device_id === localDevice) return;
            this.state = record.state;
            this.lastSyncedAt = record.client_updated_at || record.updated_at || new Date().toISOString();
            this.status = "synced";
            this.lastError = null;
            writeJson(CACHE_STATE_KEY, { state: this.state, updatedAt: this.lastSyncedAt });
            this.emit();
          } catch {
            // ignore malformed frame
          }
        };

        ws.onclose = () => {
          this.realtimeConnected = false;
          clearTimers();
          this.emit();
          if (!closed) scheduleReconnect();
        };

        ws.onerror = () => {
          this.realtimeConnected = false;
          if (ws) ws.close();
        };
      };

      connect();

      this.stopRealtime = () => {
        closed = true;
        clearTimers();
        this.realtimeConnected = false;
        if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
          ws.close();
        }
      };
    }

    /**
     * Resolve everything from φPlanner for one calendar day object from events-1405.json.
     */
    getDayData(day) {
      const isoDate = toIsoDate(day.gregorian.year, day.gregorian.month, day.gregorian.day);
      const state = this.state;
      if (!state) {
        return { isoDate, hasState: false, source: "none", events: [], deadlines: [], tasks: [], focusMinutes: 0, totalMinutes: 0 };
      }

      const weekStartPref = state.settings && Number.isInteger(state.settings.weekStart) ? state.settings.weekStart : 0;
      const canonicalDay = Number(day.weekday.index); // 0=Sat .. 6=Fri
      const weekStartDate = getWeekStartDateKey(weekStartPref, isoDate);

      const schedules = Array.isArray(state.schedules) ? state.schedules : [];
      const weekSchedule = schedules.find(
        (s) => s.kind === "week" && !s.isArchived && s.weekStartDate === weekStartDate
      );
      const templateSchedule = schedules.find((s) => s.kind === "template" && !s.isArchived);
      const activeSchedule = weekSchedule || templateSchedule || null;

      const categories = Array.isArray(state.categories) ? state.categories : [];
      const catMap = new Map(categories.map((c) => [c.id, c]));
      const deadlineTypes = Array.isArray(state.deadlineTypes) ? state.deadlineTypes : [];
      const dtMap = new Map(deadlineTypes.map((d) => [d.id, d]));

      const events = activeSchedule
        ? (Array.isArray(state.events) ? state.events : [])
            .filter((ev) => ev.scheduleId === activeSchedule.id && Number(ev.day) === canonicalDay)
            .sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start))
            .map((ev) => {
              const cat = catMap.get(ev.categoryId);
              return {
                ...ev,
                categoryLabel: (cat && cat.label) || "",
                categoryColor: (cat && cat.color) || "#2cb5e8",
                durationMinutes: eventDurationMinutes(ev)
              };
            })
        : [];

      const deadlines = (Array.isArray(state.deadlines) ? state.deadlines : [])
        .filter((dl) => dl.dueDate === isoDate)
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === "upcoming" ? -1 : 1;
          return timeToMinutes(a.dueTime || "23:59") - timeToMinutes(b.dueTime || "23:59");
        })
        .map((dl) => {
          const dt = dtMap.get(dl.kind);
          const fallbackColor =
            dl.kind === "exam" ? "#f23645" :
            dl.kind === "assignment" ? "#ff9800" :
            dl.kind === "project" ? "#ab47bc" : "#787b86";
          const fallbackLabel =
            dl.kind === "exam" ? "امتحان" :
            dl.kind === "assignment" ? "تکلیف" :
            dl.kind === "project" ? "پروژه" : "موعد";
          return {
            ...dl,
            typeLabel: (dt && dt.label) || fallbackLabel,
            typeColor: (dt && dt.color) || fallbackColor
          };
        });

      const tasks = (Array.isArray(state.tasks) ? state.tasks : [])
        .filter((tk) => tk.dueDate === isoDate)
        .map((tk) => {
          const cat = catMap.get(tk.categoryId);
          return {
            ...tk,
            categoryLabel: (cat && cat.label) || "",
            categoryColor: (cat && cat.color) || "#089981"
          };
        });

      const focusMinutes = (Array.isArray(state.focusSessions) ? state.focusSessions : [])
        .filter((fs) => localIsoFromTimestamp(fs.startedAt) === isoDate)
        .reduce((sum, fs) => sum + Math.max(0, Number(fs.actualMinutes || 0)), 0);

      const totalMinutes = events.reduce((sum, ev) => sum + ev.durationMinutes, 0);

      return {
        isoDate,
        weekStartDate,
        hasState: true,
        source: weekSchedule ? "week" : templateSchedule ? "template" : "none",
        events,
        deadlines,
        tasks,
        focusMinutes,
        totalMinutes,
        categories
      };
    }

    async toggleDeadlineStatus(deadlineId) {
      if (!this.state) throw new Error("برنامه بارگذاری نشده است.");
      const now = new Date().toISOString();
      const deadlines = (this.state.deadlines || []).map((dl) =>
        dl.id === deadlineId
          ? { ...dl, status: dl.status === "done" ? "upcoming" : "done", updatedAt: now }
          : dl
      );
      await this.push({ ...this.state, deadlines });
    }

    async toggleTaskStatus(taskId) {
      if (!this.state) throw new Error("برنامه بارگذاری نشده است.");
      const now = new Date().toISOString();
      const tasks = (this.state.tasks || []).map((tk) =>
        tk.id === taskId
          ? { ...tk, status: tk.status === "done" ? "todo" : "done", updatedAt: now }
          : tk
      );
      await this.push({ ...this.state, tasks });
    }

    async quickAddDeadline({ title, dueDate, dueTime, kind }) {
      if (!this.state) throw new Error("ابتدا در φPlanner یک برنامه ایجاد کنید.");
      const cleanTitle = String(title || "").trim();
      if (!cleanTitle) throw new Error("عنوان موعد را وارد کنید.");
      const now = new Date().toISOString();
      const firstCat = (this.state.categories && this.state.categories[0]) || { id: "other" };
      const next = {
        id: uuid(),
        userId: this.session ? this.session.userId : null,
        scheduleId: (this.state.settings && this.state.settings.activeScheduleId) || null,
        title: cleanTitle,
        categoryId: firstCat.id,
        kind: kind || "other",
        dueDate,
        dueTime: dueTime ? String(dueTime).trim() : null,
        status: "upcoming",
        note: null,
        createdAt: now,
        updatedAt: now
      };
      await this.push({ ...this.state, deadlines: [...(this.state.deadlines || []), next] });
    }

    async quickAddTask({ title, dueDate, estimatedMinutes, priority }) {
      if (!this.state) throw new Error("ابتدا در φPlanner یک برنامه ایجاد کنید.");
      const cleanTitle = String(title || "").trim();
      if (!cleanTitle) throw new Error("عنوان کار را وارد کنید.");
      const now = new Date().toISOString();
      const firstCat = (this.state.categories && this.state.categories[0]) || { id: "other" };
      const tasks = Array.isArray(this.state.tasks) ? this.state.tasks : [];
      const next = {
        id: uuid(),
        userId: this.session ? this.session.userId : null,
        scheduleId: null,
        title: cleanTitle,
        categoryId: firstCat.id,
        estimatedMinutes: Math.max(5, Number(estimatedMinutes) || 45),
        priority: priority || "medium",
        status: "todo",
        deadlineId: null,
        dueDate,
        scheduledEventId: null,
        note: null,
        sortOrder: tasks.length,
        createdAt: now,
        updatedAt: now
      };
      await this.push({ ...this.state, tasks: [...tasks, next] });
    }
  }

  global.phiPlannerSync = new PhiPlannerSyncClient();
})(window);
