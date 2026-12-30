/* ============================================================================
   AKTIERADAR — App Logic, Charts, Reverse DCF, Portfolio & Screener
   ============================================================================ */
(function () {
  "use strict";

  const STORAGE_KEY = "aktieradar_state_v2";
  const LEGACY_KEY = "aktieradar_ultra_clean_v1";
  const GEMINI_KEY_STORAGE = "aktieradar_gemini_api_key_v1";
  const GEMINI_DETACHED_KEY = "aktieradar_gemini_detached_v1";
  const MATLISTAN_KEY_STORAGE = "matlista_gemini_api_key_v1";

  let appData = null;
  let isDemoMode = true;
  let activeTab = "overview";
  let screenerFilter = "all";
  let screenerSort = "score";
  let activeDeepId = null;

  let userState = {
    hasCustomState: false,
    holdings: [],
    outcomeLog: [],
    customCompanies: [],
    notes: {},
    aiCache: {},
    settings: {
      testCapital: 50000,
      maxPositionPct: 10,
      theme: "dark"
    }
  };

  /* ==========================================================================
     1. HJÄLPFUNKTIONER & FORMATERING
     ========================================================================== */
  function fmtNum(v, d = 1) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return "–";
    return Number(v).toLocaleString("sv-SE", { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function fmtPct(v, d = 1, plus = false) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return "–";
    const n = Number(v);
    return (plus && n > 0 ? "+" : "") + fmtNum(n, d) + " %";
  }

  function fmtSek(v, plus = false) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return "–";
    const n = Math.round(Number(v));
    return (plus && n > 0 ? "+" : "") + n.toLocaleString("sv-SE") + " kr";
  }

  function fmtDateSv(iso) {
    if (!iso) return "–";
    try {
      const dt = new Date(iso);
      if (isNaN(dt.getTime())) return String(iso);
      return dt.toLocaleString("sv-SE", {
        year: "numeric", month: "short", day: "numeric",
        hour: "2-digit", minute: "2-digit"
      });
    } catch (e) {
      return String(iso);
    }
  }

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function todayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  function toast(msg) {
    const wrap = document.getElementById("toastWrap");
    if (!wrap) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  /* ==========================================================================
     2. REVERSE DCF & BENCHMARK-MATEMATIK
     ========================================================================== */
  function calcDcfFairValue(fcf0, g10, wacc, gTerm) {
    if (!Number.isFinite(fcf0) || fcf0 <= 0 || wacc <= gTerm + 0.001) return null;
    let pv = 0;
    let fcf = fcf0;
    for (let t = 1; t <= 10; t++) {
      fcf *= (1 + g10);
      pv += fcf / Math.pow(1 + wacc, t);
    }
    const tv = (fcf * (1 + gTerm)) / (wacc - gTerm);
    return pv + tv / Math.pow(1 + wacc, 10);
  }

  function calcImpliedGrowth(price, fcf0, waccPct, gTermPct) {
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(fcf0) || fcf0 <= 0) return null;
    const wacc = waccPct / 100;
    const gTerm = gTermPct / 100;
    if (wacc <= gTerm + 0.001) return null;
    let lo = -0.5;
    let hi = 1.5;
    for (let i = 0; i < 55; i++) {
      const mid = (lo + hi) / 2;
      const val = calcDcfFairValue(fcf0, mid, wacc, gTerm);
      if (val === null) return null;
      if (val < price) lo = mid; else hi = mid;
    }
    return ((lo + hi) / 2) * 100;
  }

  function calcBenchmarkReturnSince(buyDate) {
    const hist = appData?.benchmark?.history;
    if (!Array.isArray(hist) || hist.length < 2 || !buyDate) return null;
    const latest = hist[hist.length - 1];
    let start = hist.find(p => p.d >= buyDate);
    if (!start) start = hist[0];
    if (!start || !start.c || !latest?.c) return null;
    return Number((((latest.c - start.c) / start.c) * 100).toFixed(1));
  }

  /* ==========================================================================
     3. INLINE SVG SPARKLINE & INTERAKTIV KURSGRAF
     ========================================================================== */
  function buildSparklineSvg(history, width = 76, height = 26) {
    if (!Array.isArray(history) || history.length < 2) {
      return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true"></svg>`;
    }
    const vals = history.slice(-24).map(p => Number(p.c ?? p)).filter(Number.isFinite);
    if (vals.length < 2) return "";
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;
    const pad = 2;
    const pts = vals.map((v, i) => {
      const x = pad + (i / (vals.length - 1)) * (width - pad * 2);
      const y = height - pad - ((v - min) / span) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const up = vals[vals.length - 1] >= vals[0];
    const color = up ? "var(--green)" : "var(--red)";
    return `
      <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">
        <polyline fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" points="${pts.join(" ")}" />
      </svg>
    `;
  }

  function renderDetailChart(container, history, buyPrice) {
    if (!Array.isArray(history) || history.length < 2) {
      container.innerHTML = `<div class="text-muted" style="font-size:12.5px; padding:12px 0;">Prishistorik saknas för detta bolag.</div>`;
      return;
    }
    const pts = history.filter(p => p && Number.isFinite(Number(p.c)));
    if (pts.length < 2) return;

    const W = 580;
    const H = 148;
    const padX = 6;
    const padY = 14;
    const vals = pts.map(p => Number(p.c));
    const allVals = Number.isFinite(buyPrice) && buyPrice > 0 ? vals.concat([buyPrice]) : vals;
    const min = Math.min(...allVals);
    const max = Math.max(...allVals);
    const span = max - min || 1;

    const coords = pts.map((p, i) => {
      const x = padX + (i / (pts.length - 1)) * (W - padX * 2);
      const y = H - padY - ((Number(p.c) - min) / span) * (H - padY * 2);
      return { x, y, d: p.d, c: Number(p.c) };
    });

    const first = vals[0];
    const last = vals[vals.length - 1];
    const diffPct = first > 0 ? ((last - first) / first) * 100 : 0;
    const stroke = last >= first ? "var(--green)" : "var(--red)";
    const gradId = "grad-" + Math.random().toString(36).slice(2, 8);

    const linePath = coords.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${H} L${coords[0].x.toFixed(1)},${H} Z`;

    let buyLineHtml = "";
    if (Number.isFinite(buyPrice) && buyPrice > 0) {
      const by = H - padY - ((buyPrice - min) / span) * (H - padY * 2);
      buyLineHtml = `
        <line x1="${padX}" y1="${by.toFixed(1)}" x2="${W - padX}" y2="${by.toFixed(1)}" stroke="var(--blue)" stroke-width="1.2" stroke-dasharray="4 4" opacity="0.85" />
        <text x="${W - padX - 4}" y="${Math.max(12, by - 4).toFixed(1)}" text-anchor="end" fill="var(--blue)" font-size="10.5" font-family="var(--font-mono)">GAV ${fmtNum(buyPrice, 2)} kr</text>
      `;
    }

    container.innerHTML = `
      <div class="price-chart-meta num">
        <span id="chartRangeLabel">${esc(pts[0].d)} – ${esc(pts[pts.length - 1].d)}</span>
        <span id="chartHoverVal" class="${diffPct >= 0 ? "text-green" : "text-red"}" style="font-weight:700;">Period: ${fmtPct(diffPct, 1, true)}</span>
      </div>
      <svg class="price-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" id="detailPriceSvg">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${stroke}" stop-opacity="0.22" />
            <stop offset="100%" stop-color="${stroke}" stop-opacity="0.0" />
          </linearGradient>
        </defs>
        <path d="${areaPath}" fill="url(#${gradId})" />
        ${buyLineHtml}
        <path d="${linePath}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        <line id="chartCrosshair" x1="0" y1="0" x2="0" y2="${H}" stroke="var(--text-dim)" stroke-width="1" stroke-dasharray="3 3" style="display:none;" />
        <circle id="chartDot" cx="0" cy="0" r="4.5" fill="${stroke}" stroke="var(--surface)" stroke-width="2" style="display:none;" />
      </svg>
    `;

    const svg = container.querySelector("#detailPriceSvg");
    const crosshair = container.querySelector("#chartCrosshair");
    const dot = container.querySelector("#chartDot");
    const hoverVal = container.querySelector("#chartHoverVal");
    const defaultText = `Period: ${fmtPct(diffPct, 1, true)}`;

    const handleMove = (clientX) => {
      const rect = svg.getBoundingClientRect();
      const rel = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const idx = Math.round(rel * (coords.length - 1));
      const pt = coords[idx];
      if (!pt) return;
      crosshair.setAttribute("x1", pt.x.toFixed(1));
      crosshair.setAttribute("x2", pt.x.toFixed(1));
      crosshair.style.display = "block";
      dot.setAttribute("cx", pt.x.toFixed(1));
      dot.setAttribute("cy", pt.y.toFixed(1));
      dot.style.display = "block";
      hoverVal.className = "";
      hoverVal.style.color = "var(--text)";
      hoverVal.textContent = `${pt.d} · ${fmtNum(pt.c, 2)} kr`;
    };

    svg.addEventListener("mousemove", e => handleMove(e.clientX));
    svg.addEventListener("touchmove", e => {
      if (e.touches[0]) handleMove(e.touches[0].clientX);
    }, { passive: true });
    svg.addEventListener("mouseleave", () => {
      crosshair.style.display = "none";
      dot.style.display = "none";
      hoverVal.className = diffPct >= 0 ? "text-green" : "text-red";
      hoverVal.style.color = "";
      hoverVal.textContent = defaultText;
    });
  }

  /* ==========================================================================
     4. STATE & LAGRING
     ========================================================================== */
  function loadLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved && typeof saved === "object") {
        userState.hasCustomState = Boolean(saved.hasCustomState || saved.holdings || saved.outcomeLog);
        if (Array.isArray(saved.holdings)) userState.holdings = saved.holdings;
        if (Array.isArray(saved.outcomeLog)) userState.outcomeLog = saved.outcomeLog;
        if (Array.isArray(saved.customCompanies)) userState.customCompanies = saved.customCompanies;
        if (saved.notes && typeof saved.notes === "object") userState.notes = saved.notes;
        if (saved.aiCache && typeof saved.aiCache === "object") userState.aiCache = saved.aiCache;
        if (saved.settings && typeof saved.settings === "object") {
          userState.settings = { ...userState.settings, ...saved.settings };
        }
      }
    } catch (e) {}
  }

  function getGeminiKeyInfo() {
    try {
      const own = String(localStorage.getItem(GEMINI_KEY_STORAGE) || "").trim();
      if (own) return { key: own, source: "local" };
      const detached = localStorage.getItem(GEMINI_DETACHED_KEY) === "1";
      if (!detached) {
        const shared = String(localStorage.getItem(MATLISTAN_KEY_STORAGE) || "").trim();
        if (shared) return { key: shared, source: "matlistan" };
      }
    } catch (e) {}
    return { key: "", source: "none" };
  }

  function saveGeminiKey(val) {
    const clean = String(val || "").trim();
    try {
      if (clean) {
        localStorage.setItem(GEMINI_KEY_STORAGE, clean);
        localStorage.removeItem(GEMINI_DETACHED_KEY);
      } else {
        localStorage.removeItem(GEMINI_KEY_STORAGE);
        localStorage.setItem(GEMINI_DETACHED_KEY, "1");
      }
    } catch (e) {}
  }

  function applyAiCacheToCompany(c) {
    const cached = userState.aiCache && userState.aiCache[c.id];
    if (!cached) return c;
    if (cached.aiSummary) c.aiSummary = cached.aiSummary;
    if (Array.isArray(cached.bearCase) && cached.bearCase.length > 0) c.bearCase = cached.bearCase;
    if (cached.rhetoricDiff) c.rhetoricDiff = cached.rhetoricDiff;
    if (Array.isArray(cached.redFlags)) c.redFlags = cached.redFlags;
    c.aiUpdatedAt = cached.updatedAt || "";
    c.aiModel = cached.model || "Gemini";
    return c;
  }

  async function callGeminiForCompany(company) {
    const { key } = getGeminiKeyInfo();
    if (!key) {
      throw new Error("NO_KEY");
    }

    const implied = calcImpliedGrowth(company.currentPrice, company.fcfPerShare, 10, 2.5);
    const payload = {
      name: company.name,
      ticker: company.ticker,
      sector: company.sector || "",
      currentPriceSek: company.currentPrice,
      change1mPct: company.change1m,
      change3mPct: company.change3m,
      peRatio: company.peRatio,
      ocfEbitdaPct: company.ocfRatio,
      fcfPerShareSek: company.fcfPerShare,
      histGrowthPct: company.histGrowth,
      impliedFcfGrowth10yPct: implied !== null ? Number(implied.toFixed(1)) : null,
      shortInterestPct: company.shortPct,
      shortDiff30dPp: company.shortDiff,
      vetoOk: company.vetoOk,
      vetoDetails: company.veto,
      signals: company.signals,
      insiderTrades30d: (company.insiderTrades || []).slice(0, 6),
      marEvents: (company.marEvents || []).slice(0, 4).map(e => `${e.date}: ${e.title}`)
    };

    const prompt =
      "Du är en nykter, kritisk nordisk aktieanalytiker. Analysera bolagsdatan nedan på svenska. " +
      "Returnera ENDAST giltig JSON med exakt dessa nycklar:\n" +
      '- "aiSummary": string (2–3 korta, skarpa meningar med konkreta siffror och tydlig slutsats)\n' +
      '- "bearCase": array med exakt 3 korta, bolagsspecifika motargument/risker på svenska\n' +
      '- "rhetoricDiff": string (1–2 meningar som sammanfattar signalbilden från MAR-nyheter, insynshandel och blankning)\n' +
      '- "redFlags": array med 0–2 objekt { "severity": "Hög"|"Medel"|"Låg", "title": string, "note": string, "source": "Aktieradar AI", "quote": "" } (endast verkliga risker från datan, annars tom array [])\n\n' +
      "Data:\n" + JSON.stringify(payload);

    const models = [
      "gemini-2.5-flash",
      "gemini-3-flash-preview",
      "gemini-2.5-flash-lite"
    ];

    let lastError = "Kunde inte kontakta Gemini AI.";
    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 25000);
      try {
        const url = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + encodeURIComponent(key);
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: "application/json"
            }
          })
        });
        clearTimeout(timeoutId);
        const data = await res.json();
        if (!res.ok) {
          lastError = (data && data.error && data.error.message) ? data.error.message : ("HTTP " + res.status);
          continue;
        }
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
        const parsed = JSON.parse(cleaned);
        if (!parsed || typeof parsed.aiSummary !== "string") {
          lastError = "Oväntat JSON-svar från Gemini.";
          continue;
        }
        const entry = {
          aiSummary: parsed.aiSummary,
          bearCase: Array.isArray(parsed.bearCase) ? parsed.bearCase.slice(0, 3) : company.bearCase,
          rhetoricDiff: typeof parsed.rhetoricDiff === "string" ? parsed.rhetoricDiff : company.rhetoricDiff,
          redFlags: Array.isArray(parsed.redFlags) ? parsed.redFlags.slice(0, 3) : company.redFlags,
          updatedAt: new Date().toISOString(),
          model
        };
        userState.aiCache[company.id] = entry;
        applyAiCacheToCompany(company);
        saveUserState();
        return entry;
      } catch (err) {
        clearTimeout(timeoutId);
        lastError = err && err.name === "AbortError" ? "Tidsgränsen för Gemini nåddes." : (err.message || lastError);
      }
    }
    throw new Error(lastError);
  }

  function saveUserState() {
    userState.hasCustomState = true;
    userState.holdings = appData.holdings;
    userState.outcomeLog = appData.outcomeLog;
    userState.customCompanies = appData.companies.filter(c => String(c.id).startsWith("custom-"));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(userState));
    } catch (e) {}
  }

  function validateData(obj) {
    if (!obj || !Array.isArray(obj.companies)) throw new Error("Saknar companies-lista.");
    if (!Array.isArray(obj.holdings)) obj.holdings = [];
    if (!Array.isArray(obj.outcomeLog)) obj.outcomeLog = [];
    return obj;
  }

  function mergeUserState(data, demoMode) {
    const merged = JSON.parse(JSON.stringify(data));
    if (Array.isArray(userState.customCompanies)) {
      userState.customCompanies.forEach(cc => {
        if (!merged.companies.some(c => c.id === cc.id)) merged.companies.push(cc);
      });
    }
    merged.companies.forEach(applyAiCacheToCompany);

    if (userState.hasCustomState) {
      // Filtrera bort ev. gamla demoinnehav om vi är i LIVE-läge och de inte finns i companies
      merged.holdings = userState.holdings.filter(h =>
        merged.companies.some(c => c.id === h.companyId)
      );
      merged.outcomeLog = userState.outcomeLog.map(l => {
        if (l.status === "Öppen" && l.companyId) {
          const m = merged.companies.find(c => c.id === l.companyId);
          const autoOmx = calcBenchmarkReturnSinceFrom(merged, l.date);
          return {
            ...l,
            currentPrice: m && m.currentPrice ? m.currentPrice : l.currentPrice,
            omxsgiReturn: autoOmx !== null ? autoOmx : l.omxsgiReturn
          };
        }
        return l;
      });
    } else if (!demoMode) {
      merged.holdings = [];
      merged.outcomeLog = [];
    }
    return merged;
  }

  function calcBenchmarkReturnSinceFrom(dataObj, buyDate) {
    const hist = dataObj?.benchmark?.history;
    if (!Array.isArray(hist) || hist.length < 2 || !buyDate) return null;
    const latest = hist[hist.length - 1];
    let start = hist.find(p => p.d >= buyDate);
    if (!start) return null;
    if (!start.c || !latest?.c) return null;
    return Number((((latest.c - start.c) / start.c) * 100).toFixed(1));
  }

  function getCompany(id) { return appData.companies.find(c => c.id === id) || null; }
  function getHolding(id) { return appData.holdings.find(h => h.companyId === id) || null; }
  function isOwned(id) { return appData.holdings.some(h => h.companyId === id); }

  function getTop3() {
    return appData.companies
      .filter(c => !isOwned(c.id) && c.vetoOk !== false && c.action !== "SÄLJ" && c.action !== "UNDVIK")
      .sort((a, b) => (b.buyScore || 0) - (a.buyScore || 0))
      .slice(0, 3);
  }

  function applyTheme(theme) {
    const t = theme === "light" ? "light" : "dark";
    userState.settings.theme = t;
    document.documentElement.setAttribute("data-theme", t);
    const meta = document.getElementById("themeColorMeta");
    if (meta) meta.setAttribute("content", t === "light" ? "#F4F6F9" : "#090D14");
    const iconEl = document.getElementById("themeIcon");
    if (iconEl) {
      iconEl.innerHTML = t === "dark"
        ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>`
        : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`;
    }
  }

  async function fetchLiveData(showFeedback = false) {
    const btn = document.getElementById("btnRefreshData");
    if (btn) btn.classList.add("spinning");
    if (window.location.protocol !== "file:") {
      try {
        const res = await fetch(`./dashboard_data.json?t=${Date.now()}`, { cache: "no-store" });
        if (res.ok) {
          const json = validateData(await res.json());
          if (json.companies.length > 0) {
            isDemoMode = json.source === "demo";
            appData = mergeUserState(json, isDemoMode);
            renderAll();
            if (btn) btn.classList.remove("spinning");
            if (showFeedback) toast(`Uppdaterade ${appData.companies.length} bolag (${isDemoMode ? "DEMO" : "LIVE"}).`);
            return;
          }
        }
      } catch (e) {}
    }
    isDemoMode = true;
    appData = mergeUserState(window.AKTIERADAR_DEMO_DATA, true);
    renderAll();
    if (btn) btn.classList.remove("spinning");
    if (showFeedback) toast("Kunde inte hitta dashboard_data.json — visar demodata.");
  }

  /* ==========================================================================
     5. RENDERING: ÖVERSIKT
     ========================================================================== */
  function renderOverview() {
    const pill = document.getElementById("statusPill");
    pill.classList.toggle("live", !isDemoMode);
    document.getElementById("statusText").textContent = isDemoMode ? "DEMO" : "LIVE";

    // Portföljsummering
    const stripEl = document.getElementById("portfolioStrip");
    let totalValue = 0;
    let totalCost = 0;
    let sellAlerts = 0;
    const validHoldings = appData.holdings.filter(h => getCompany(h.companyId));

    validHoldings.forEach(h => {
      const c = getCompany(h.companyId);
      const shares = Number(h.shares || 0);
      totalValue += shares * Number(c.currentPrice || 0);
      totalCost += shares * Number(h.buyPrice || 0);
      if (c.action === "SÄLJ" || c.vetoOk === false) sellAlerts++;
    });

    if (validHoldings.length > 0) {
      const pnlSek = totalValue - totalCost;
      const pnlPct = totalCost > 0 ? (pnlSek / totalCost) * 100 : 0;
      stripEl.style.display = "grid";
      stripEl.innerHTML = `
        <div class="pstrip-card">
          <div class="pstrip-label">Portföljvärde</div>
          <div class="pstrip-val num">${fmtSek(totalValue)}</div>
          <div class="pstrip-sub">${validHoldings.length} innehav</div>
        </div>
        <div class="pstrip-card">
          <div class="pstrip-label">Orealiserat utfall</div>
          <div class="pstrip-val num ${pnlSek >= 0 ? "text-green" : "text-red"}">${fmtPct(pnlPct, 1, true)}</div>
          <div class="pstrip-sub num ${pnlSek >= 0 ? "text-green" : "text-red"}">${fmtSek(pnlSek, true)}</div>
        </div>
        <div class="pstrip-card">
          <div class="pstrip-label">Portföljstatus</div>
          <div class="pstrip-val ${sellAlerts > 0 ? "text-red" : "text-green"}">${sellAlerts > 0 ? `${sellAlerts} säljvarning` : "Allt OK"}</div>
          <div class="pstrip-sub">${sellAlerts > 0 ? "Granska spärrfilter nu" : "Alla innehav klarar veto"}</div>
        </div>
      `;
    } else {
      stripEl.style.display = "none";
    }

    // Sektion 1: Mina innehav
    const hEl = document.getElementById("holdingsList");
    if (validHoldings.length === 0) {
      hEl.innerHTML = `
        <div class="empty-box">
          Inga aktiva innehav ännu. Klicka <strong>Köpt</strong> på en kandidat nedan eller <strong>+ Lägg till innehav</strong> för att börja följa din portfölj.
        </div>
      `;
    } else {
      hEl.innerHTML = `<div class="clean-list">` + validHoldings.map(h => {
        const c = getCompany(h.companyId);
        const isSell = c.action === "SÄLJ" || c.vetoOk === false;
        const pct = h.buyPrice > 0 ? ((c.currentPrice - h.buyPrice) / h.buyPrice) * 100 : 0;
        const valSek = (h.shares || 0) * c.currentPrice;
        return `
          <div class="holding-row" data-deep="${esc(c.id)}">
            <div class="holding-left">
              <div class="holding-name">${esc(c.name)}</div>
              <div class="holding-meta num">${esc(c.ticker)} · ${h.shares || 0} st · ${fmtNum(c.currentPrice, 2)} kr</div>
            </div>
            <div class="holding-spark">${buildSparklineSvg(c.priceHistory, 68, 24)}</div>
            <div class="holding-right">
              <div class="holding-nums">
                <span class="holding-pct num ${pct >= 0 ? "text-green" : "text-red"}">${fmtPct(pct, 1, true)}</span>
                <span class="holding-val num">${fmtSek(valSek)}</span>
              </div>
              <span class="badge ${isSell ? "badge-sell" : "badge-hold"}">${isSell ? "SÄLJ" : "BEHÅLL"}</span>
              <span class="chevron" aria-hidden="true">›</span>
            </div>
          </div>
        `;
      }).join("") + `</div>`;
    }

    // Sektion 2: Köp nu (Topp 3)
    const top3 = getTop3();
    const eligibleCount = appData.companies.filter(c => !isOwned(c.id) && c.vetoOk !== false && c.action !== "SÄLJ" && c.action !== "UNDVIK").length;
    document.getElementById("top3Meta").textContent = `${eligibleCount} veto-godkända i urvalet`;

    const tEl = document.getElementById("top3List");
    if (top3.length === 0) {
      tEl.innerHTML = `<div class="empty-box">Inga fler köpkandidater just nu.</div>`;
    } else {
      tEl.innerHTML = top3.map((c, i) => {
        const score = Math.max(0, Math.min(100, Number(c.buyScore || 0)));
        const highlights = buildSignalHighlight(c);
        return `
          <div class="buy-row rank-${i + 1}" data-deep="${esc(c.id)}">
            <div class="buy-left">
              <span class="rank-num num">#${i + 1}</span>
              <div class="buy-title-wrap">
                ${i === 0 ? `<div class="best-tag">Starkast signal</div>` : ""}
                <div class="buy-name">${esc(c.name)} <span class="num text-muted" style="font-size:12px; font-weight:500;">${esc(c.ticker)}</span></div>
                <div class="buy-signals">${esc(highlights)}</div>
              </div>
            </div>
            <div class="holding-spark">${buildSparklineSvg(c.priceHistory, 66, 24)}</div>
            <div class="buy-right">
              <div class="meter-box">
                <span class="meter-score num">${score}/100</span>
                <div class="meter-track"><div class="meter-fill" style="width:${score}%;"></div></div>
              </div>
              <button class="btn-buy-mini" type="button" data-buy="${esc(c.id)}">Köpt</button>
            </div>
          </div>
        `;
      }).join("");
    }

    // Sektion 3: AI-analys (Gemini) längst ned på Översikt
    renderOverviewAi();

    // Uppdateringsfot
    const bm = appData.benchmark;
    const bmText = bm && Number.isFinite(bm.change1m)
      ? `${esc(bm.name || "OMX")} 1M: ${fmtPct(bm.change1m, 1, true)}`
      : `${appData.companies.length} bolag bevakade`;
    document.getElementById("dataFooter").innerHTML = `
      <span>Senast uppdaterad: <strong class="num">${esc(fmtDateSv(appData.generatedAt))}</strong></span>
      <span class="num">${bmText}</span>
    `;

    bindCompanyClicks();
  }

  function renderOverviewAi() {
    const el = document.getElementById("overviewAiList");
    const headBtn = document.getElementById("btnOverviewRunAi");
    if (!el) return;

    const { key } = getGeminiKeyInfo();
    const top3Ids = getTop3().map(c => c.id);
    const analyzed = appData.companies
      .filter(c => Boolean(c.aiUpdatedAt))
      .sort((a, b) => {
        const aPri = isOwned(a.id) ? 0 : (top3Ids.includes(a.id) ? 1 : 2);
        const bPri = isOwned(b.id) ? 0 : (top3Ids.includes(b.id) ? 1 : 2);
        if (aPri !== bPri) return aPri - bPri;
        return String(b.aiUpdatedAt || "").localeCompare(String(a.aiUpdatedAt || ""));
      });

    if (headBtn) {
      headBtn.textContent = analyzed.length > 0 ? "Uppdatera AI-analys" : "Kör AI-analys";
    }

    if (analyzed.length === 0) {
      el.innerHTML = key
        ? `
          <div class="empty-box">
            <div>Inga Gemini AI-analyser körda ännu. Klicka nedan så analyseras dina innehav och Topp 3-kandidater direkt.</div>
            <div class="ai-empty-actions">
              <button class="btn btn-sm btn-primary" id="btnOverviewRunAiEmpty" type="button">Kör AI-analys nu</button>
            </div>
          </div>
        `
        : `
          <div class="empty-box">
            <div>Lägg in din Gemini API-nyckel (samma som i Matlistan) under <strong>Datamotor</strong> så visas AI-analyser av dina innehav och Topp 3 direkt här.</div>
            <div class="ai-empty-actions">
              <button class="btn btn-sm" id="btnOverviewGoToKey" type="button">Lägg in API-nyckel</button>
            </div>
          </div>
        `;
      const runEmptyBtn = document.getElementById("btnOverviewRunAiEmpty");
      if (runEmptyBtn) runEmptyBtn.onclick = () => runBatchAi(runEmptyBtn, false);
      const goKeyBtn = document.getElementById("btnOverviewGoToKey");
      if (goKeyBtn) {
        goKeyBtn.onclick = () => {
          switchTab("engine");
          const inp = document.getElementById("geminiKeyInput");
          if (inp) { inp.focus(); inp.scrollIntoView({ behavior: "smooth", block: "center" }); }
        };
      }
      return;
    }

    el.innerHTML = `<div class="ai-feed-stack">` + analyzed.map(c => {
      const owned = isOwned(c.id);
      const isSell = c.action === "SÄLJ" || c.vetoOk === false;
      const top3Idx = top3Ids.indexOf(c.id);
      let badgeHtml = `<span class="pill pill-muted num">${c.buyScore || 0}/100</span>`;
      if (owned) {
        badgeHtml = `<span class="pill ${isSell ? "pill-red" : "pill-blue"}">${isSell ? "SÄLJ" : "Innehav"}</span>`;
      } else if (top3Idx >= 0) {
        badgeHtml = `<span class="pill pill-green">Köp #${top3Idx + 1}</span>`;
      } else if (c.vetoOk === false) {
        badgeHtml = `<span class="pill pill-red">Veto Stop</span>`;
      }
      const bearFirst = Array.isArray(c.bearCase) && c.bearCase.length > 0 ? c.bearCase[0] : "";
      const timeStr = fmtDateSv(c.aiUpdatedAt);
      return `
        <article class="ai-feed-card" data-deep="${esc(c.id)}">
          <div class="ai-feed-head">
            <div class="ai-feed-title">
              <span>${esc(c.name)}</span>
              <span class="num text-muted" style="font-size:12px; font-weight:500;">${esc(c.ticker)}</span>
            </div>
            <div class="ai-feed-meta">
              ${badgeHtml}
              <span class="num">${esc(timeStr)}</span>
            </div>
          </div>
          <p class="ai-feed-summary">${esc(c.aiSummary || "")}</p>
          ${bearFirst ? `<div class="ai-feed-bear"><strong>Risk:</strong> ${esc(bearFirst)}</div>` : ""}
        </article>
      `;
    }).join("") + `</div>`;
  }

  async function runBatchAi(triggerBtn, jumpToOverview = false) {
    const { key } = getGeminiKeyInfo();
    if (!key) {
      switchTab("engine");
      const inp = document.getElementById("geminiKeyInput");
      if (inp) { inp.focus(); inp.scrollIntoView({ behavior: "smooth", block: "center" }); }
      toast("Lägg först in din Gemini API-nyckel under Datamotor.");
      return;
    }
    const targets = [];
    const seen = new Set();
    appData.holdings.forEach(h => {
      const c = getCompany(h.companyId);
      if (c && !seen.has(c.id)) { seen.add(c.id); targets.push(c); }
    });
    getTop3().forEach(c => {
      if (!seen.has(c.id)) { seen.add(c.id); targets.push(c); }
    });
    if (targets.length === 0) {
      toast("Inga bolag att analysera.");
      return;
    }
    const origLabel = triggerBtn ? triggerBtn.textContent : "";
    if (triggerBtn) triggerBtn.disabled = true;
    let okCount = 0;
    for (let i = 0; i < targets.length; i++) {
      if (triggerBtn) triggerBtn.textContent = `Analyserar ${i + 1}/${targets.length}...`;
      try {
        await callGeminiForCompany(targets[i]);
        okCount++;
      } catch (err) {
        toast(`Kunde inte analysera ${targets[i].name}: ${err.message}`);
        break;
      }
    }
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = origLabel;
    }
    renderAll();
    if (okCount > 0) {
      toast(`AI-analyserade ${okCount} bolag med Gemini.`);
      if (jumpToOverview) {
        switchTab("overview");
        const sec = document.getElementById("overviewAiSection");
        if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  }

  function buildSignalHighlight(c) {
    const parts = [];
    if (c.insiderTrades && c.insiderTrades.some(t => t.amountSek > 0)) {
      const buys = c.insiderTrades.filter(t => t.amountSek > 0).length;
      parts.push(`${buys} insynsköp`);
    }
    if (Number.isFinite(c.ocfRatio) && c.ocfRatio > 0) {
      parts.push(`OCF ${Math.round(c.ocfRatio)} %`);
    }
    if (Number.isFinite(c.shortPct)) {
      parts.push(`Blankning ${fmtNum(c.shortPct, 2)} %`);
    }
    if (Number.isFinite(c.currentPrice)) {
      parts.push(`${fmtNum(c.currentPrice, 2)} kr`);
    }
    return parts.join(" · ");
  }

  /* ==========================================================================
     6. RENDERING: ALLA BOLAG (SCREENER)
     ========================================================================== */
  function renderAllCompanies() {
    const q = (document.getElementById("allSearch").value || "").trim().toLowerCase();
    let list = appData.companies.filter(c => {
      if (q) {
        const hay = `${c.name} ${c.ticker} ${c.sector || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (screenerFilter === "buyable") return c.vetoOk !== false && c.action !== "SÄLJ" && c.action !== "UNDVIK";
      if (screenerFilter === "owned") return isOwned(c.id);
      if (screenerFilter === "veto") return c.vetoOk === false;
      if (screenerFilter === "insider") return Array.isArray(c.insiderTrades) && c.insiderTrades.some(t => t.amountSek > 0);
      return true;
    });

    list.sort((a, b) => {
      if (screenerSort === "change1m") return (b.change1m ?? -999) - (a.change1m ?? -999);
      if (screenerSort === "short") return (a.shortPct ?? 999) - (b.shortPct ?? 999);
      if (screenerSort === "price") return (b.currentPrice ?? 0) - (a.currentPrice ?? 0);
      if (screenerSort === "name") return a.name.localeCompare(b.name, "sv");
      return (b.buyScore || 0) - (a.buyScore || 0);
    });

    document.getElementById("allCountSub").textContent = `Visar ${list.length} av ${appData.companies.length} bevakade bolag`;

    const tbody = document.getElementById("allTableBody");
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-muted" style="text-align:center; padding:26px;">Inga bolag matchar filtret.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(c => {
      const owned = isOwned(c.id);
      let st = `<span class="pill pill-green">Veto OK</span>`;
      if (c.vetoOk === false) st = `<span class="pill pill-red">Veto Stop</span>`;
      else if (owned) st = `<span class="pill pill-blue">Innehav</span>`;

      const ch1m = c.change1m;
      const ch1mHtml = Number.isFinite(ch1m)
        ? `<span class="${ch1m >= 0 ? "text-green" : "text-red"}">${fmtPct(ch1m, 1, true)}</span>`
        : `<span class="text-muted">–</span>`;

      const shortHtml = Number.isFinite(c.shortPct)
        ? `<span class="${c.shortPct > 1.5 ? "text-red" : "text-muted"}">${fmtNum(c.shortPct, 2)} %</span>`
        : `<span class="text-muted">–</span>`;

      return `
        <tr class="clickable" data-deep="${esc(c.id)}">
          <td>
            <span class="co-cell-name">${esc(c.name)}</span>
            <span class="co-cell-sub"><span class="num">${esc(c.ticker)}</span>${c.sector ? `<span>·</span><span>${esc(c.sector)}</span>` : ""}</span>
          </td>
          <td class="hide-xs">${buildSparklineSvg(c.priceHistory, 64, 22)}</td>
          <td>${st}</td>
          <td class="num num-col"><strong>${c.buyScore || 0}</strong><span class="text-muted">/100</span></td>
          <td class="num num-col hide-sm">${ch1mHtml}</td>
          <td class="num num-col hide-md">${shortHtml}</td>
          <td class="num num-col"><strong>${fmtNum(c.currentPrice, 2)}</strong> kr</td>
        </tr>
      `;
    }).join("");

    bindCompanyClicks();
  }

  /* ==========================================================================
     7. RENDERING: UTFALLSLOGG & ALFA-GRAF
     ========================================================================== */
  function renderLog() {
    const logs = (appData.outcomeLog || []).slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    let sumRet = 0, sumOmx = 0, wins = 0;
    const rows = logs.map(l => {
      const ret = l.entryPrice > 0 ? ((l.currentPrice - l.entryPrice) / l.entryPrice) * 100 : 0;
      const omx = Number(l.omxsgiReturn || 0);
      const alpha = ret - omx;
      sumRet += ret;
      sumOmx += omx;
      if (ret > omx) wins++;
      return { ...l, ret, omx, alpha };
    });

    const n = rows.length;
    const avgRet = n ? sumRet / n : 0;
    const avgOmx = n ? sumOmx / n : 0;
    const avgAlpha = avgRet - avgOmx;

    document.getElementById("logKpis").innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Snittavkastning</div><div class="kpi-val num ${avgRet >= 0 ? "text-green" : "text-red"}">${fmtPct(avgRet, 1, true)}</div></div>
      <div class="kpi-card"><div class="kpi-label">OMX-snitt</div><div class="kpi-val num text-muted">${fmtPct(avgOmx, 1, true)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Snitt-alfa</div><div class="kpi-val num ${avgAlpha >= 0 ? "text-green" : "text-red"}">${avgAlpha >= 0 ? "+" : ""}${fmtNum(avgAlpha, 1)} pp</div></div>
      <div class="kpi-card"><div class="kpi-label">Slår index</div><div class="kpi-val num">${wins}/${n}</div></div>
    `;

    // Horisontell jämförelsegraf (Utfall vs OMX)
    const chartEl = document.getElementById("logChartCard");
    if (n > 0) {
      chartEl.style.display = "block";
      const maxAbs = Math.max(15, ...rows.map(r => Math.max(Math.abs(r.ret), Math.abs(r.omx))));
      const barsHtml = rows.slice(0, 8).map(r => {
        const retW = Math.min(100, (Math.abs(r.ret) / maxAbs) * 100);
        const omxW = Math.min(100, (Math.abs(r.omx) / maxAbs) * 100);
        return `
          <div style="display:grid; grid-template-columns: 140px 1fr 72px; align-items:center; gap:10px; padding:6px 0; border-bottom:1px solid var(--border); font-size:12.5px;">
            <div style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:600;">${esc(r.company)}</div>
            <div style="display:flex; flex-direction:column; gap:4px;">
              <div style="height:6px; background:var(--bg-subtle); border-radius:99px; overflow:hidden;">
                <div style="height:100%; width:${retW.toFixed(1)}%; background:${r.ret >= 0 ? "var(--green)" : "var(--red)"}; border-radius:99px;"></div>
              </div>
              <div style="height:4px; background:var(--bg-subtle); border-radius:99px; overflow:hidden;">
                <div style="height:100%; width:${omxW.toFixed(1)}%; background:var(--text-dim); border-radius:99px; opacity:0.75;"></div>
              </div>
            </div>
            <div class="num ${r.alpha >= 0 ? "text-green" : "text-red"}" style="text-align:right; font-weight:700;">${r.alpha >= 0 ? "+" : ""}${fmtNum(r.alpha, 1)} pp</div>
          </div>
        `;
      }).join("");
      chartEl.innerHTML = `
        <div class="chart-head">
          <span class="chart-title">Avkastning vs Index (Alfa)</span>
          <div class="chart-legend">
            <span><span class="legend-dot" style="background:var(--green);"></span>Bolag</span>
            <span><span class="legend-dot" style="background:var(--text-dim);"></span>OMX</span>
          </div>
        </div>
        <div>${barsHtml}</div>
      `;
    } else {
      chartEl.style.display = "none";
    }

    document.getElementById("logTableBody").innerHTML = n === 0
      ? `<tr><td colspan="9" class="text-muted" style="text-align:center; padding:24px;">Inga loggade affärer ännu.</td></tr>`
      : rows.map(l => `
          <tr>
            <td class="num text-muted">${esc(l.date)}</td>
            <td><strong>${esc(l.company)}</strong></td>
            <td><span class="pill ${l.status === "Öppen" ? "pill-blue" : "pill-muted"}">${esc(l.status)}</span></td>
            <td class="num num-col">${fmtNum(l.entryPrice, 2)}</td>
            <td class="num num-col">${fmtNum(l.currentPrice, 2)}</td>
            <td class="num num-col ${l.ret >= 0 ? "text-green" : "text-red"}">${fmtPct(l.ret, 1, true)}</td>
            <td class="num num-col text-muted hide-sm">${fmtPct(l.omx, 1, true)}</td>
            <td class="num num-col ${l.alpha >= 0 ? "text-green" : "text-red"}"><strong>${l.alpha >= 0 ? "+" : ""}${fmtNum(l.alpha, 1)} pp</strong></td>
            <td style="text-align:right; white-space:nowrap;">
              <button class="btn btn-sm btn-ghost" type="button" data-edit-log="${esc(l.id)}">Ändra</button>
            </td>
          </tr>
        `).join("");

    document.querySelectorAll("[data-edit-log]").forEach(b => {
      b.onclick = () => openLogModal(b.getAttribute("data-edit-log"));
    });
  }

  /* ==========================================================================
     8. RENDERING: DATAMOTOR & INSTÄLLNINGAR
     ========================================================================== */
  function renderEngine() {
    const vetoOkCount = appData.companies.filter(c => c.vetoOk !== false).length;
    const bm = appData.benchmark;
    document.getElementById("engineStatusBody").innerHTML = `
      <div class="status-kv"><span class="text-muted">Datakälla</span><strong class="${isDemoMode ? "text-amber" : "text-green"}">${isDemoMode ? "DEMO (fallback)" : "LIVE (dashboard_data.json)"}</strong></div>
      <div class="status-kv"><span class="text-muted">Senast genererad</span><strong class="num">${esc(fmtDateSv(appData.generatedAt))}</strong></div>
      <div class="status-kv"><span class="text-muted">Bevakade bolag</span><strong class="num">${appData.companies.length} st (${vetoOkCount} Veto OK)</strong></div>
      <div class="status-kv"><span class="text-muted">Jämförelseindex</span><strong class="num">${bm ? `${esc(bm.name)} (${fmtPct(bm.change1m, 1, true)} 1M)` : "–"}</strong></div>
    `;

    const capEl = document.getElementById("setCapital");
    const pctEl = document.getElementById("setMaxPct");
    capEl.value = userState.settings.testCapital;
    pctEl.value = userState.settings.maxPositionPct;
    updateSettingHint();

    const chips = document.getElementById("watchlistChips");
    chips.innerHTML = appData.companies
      .filter(c => !String(c.id).startsWith("custom-"))
      .map(c => `<button type="button" class="wl-chip" data-deep="${esc(c.id)}"><strong>${esc(c.name)}</strong> <span class="num text-muted">${esc(c.ticker)}</span></button>`)
      .join("");
    renderGeminiKeyUi();
    bindCompanyClicks();
  }

  function renderGeminiKeyUi() {
    const info = getGeminiKeyInfo();
    const badge = document.getElementById("geminiKeyBadge");
    const statusEl = document.getElementById("geminiKeyStatus");
    const inputEl = document.getElementById("geminiKeyInput");
    const removeBtn = document.getElementById("btnRemoveGeminiKey");
    if (!badge || !statusEl || !inputEl) return;
    const hasKey = Boolean(info.key);
    badge.classList.toggle("is-saved", hasKey);
    if (info.source === "matlistan") {
      statusEl.textContent = "Sparad (från Matlistan)";
    } else if (info.source === "local") {
      statusEl.textContent = "Sparad";
    } else {
      statusEl.textContent = "Ej angiven";
    }
    if (document.activeElement !== inputEl) {
      inputEl.value = info.key || "";
    }
    if (removeBtn) removeBtn.disabled = !hasKey;
  }

  function updateSettingHint() {
    const cap = Number(userState.settings.testCapital) || 50000;
    const pct = Number(userState.settings.maxPositionPct) || 10;
    const maxPos = Math.round(cap * (pct / 100));
    document.getElementById("settingHint").innerHTML = `Max orderstorlek per bolag: <strong class="num text-green">${fmtSek(maxPos)}</strong> (${pct} % av ${fmtSek(cap)}). Används automatiskt i kvällsorder-kalkylatorn.`;
  }

  /* ==========================================================================
     9. SLIDE-OVER PANEL: BESLUTSUNDERLAG
     ========================================================================== */
  function openDeep(companyId) {
    const c = getCompany(companyId);
    if (!c) return;
    activeDeepId = c.id;
    const holding = getHolding(c.id);
    const owned = Boolean(holding);
    const isSell = c.action === "SÄLJ" || c.vetoOk === false;
    const top3Idx = getTop3().findIndex(x => x.id === c.id);
    const limitPrice = c.currentPrice * 1.005;

    const maxOrderSek = (Number(userState.settings.testCapital) || 50000) * ((Number(userState.settings.maxPositionPct) || 10) / 100);
    const recShares = limitPrice > 0 ? Math.max(1, Math.floor(maxOrderSek / limitPrice)) : 0;

    let headerBadge = owned
      ? `<span class="badge ${isSell ? "badge-sell" : "badge-hold"}">${isSell ? "SÄLJ" : "BEHÅLL"}</span>`
      : (c.vetoOk === false
          ? `<span class="badge badge-sell">VETO STOP</span>`
          : `<span class="badge badge-hold">${top3Idx >= 0 ? `KÖP #${top3Idx + 1}` : `KÖP ${c.buyScore}/100`}</span>`);

    document.getElementById("deepTitle").textContent = c.name;
    document.getElementById("deepSub").textContent = `${c.ticker}${c.sector ? ` · ${c.sector}` : ""} · Poäng ${c.buyScore || 0}/100${c.peRatio ? ` · P/E ${fmtNum(c.peRatio, 1)}` : ""}`;

    const perfPills = [
      Number.isFinite(c.change1d) ? `<span class="pill ${c.change1d >= 0 ? "pill-green" : "pill-red"} num">1D ${fmtPct(c.change1d, 1, true)}</span>` : "",
      Number.isFinite(c.change1m) ? `<span class="pill ${c.change1m >= 0 ? "pill-green" : "pill-red"} num">1M ${fmtPct(c.change1m, 1, true)}</span>` : "",
      Number.isFinite(c.change3m) ? `<span class="pill ${c.change3m >= 0 ? "pill-green" : "pill-red"} num">3M ${fmtPct(c.change3m, 1, true)}</span>` : ""
    ].join("");

    let positionHtml = "";
    if (owned) {
      const mktVal = (holding.shares || 0) * c.currentPrice;
      const cost = (holding.shares || 0) * holding.buyPrice;
      const pnl = mktVal - cost;
      const pnlPct = cost > 0 ? (pnl / cost) * 100 : 0;
      positionHtml = `
        <div class="deep-block">
          <div class="deep-label">Ditt innehav (köpt ${esc(holding.buyDate || "–")})</div>
          <div class="position-card">
            <div>
              <div class="pos-stat-label">Antal &amp; GAV</div>
              <div class="pos-stat-val num">${holding.shares} st · ${fmtNum(holding.buyPrice, 2)} kr</div>
            </div>
            <div>
              <div class="pos-stat-label">Marknadsvärde</div>
              <div class="pos-stat-val num">${fmtSek(mktVal)}</div>
            </div>
            <div>
              <div class="pos-stat-label">Utfall</div>
              <div class="pos-stat-val num ${pnl >= 0 ? "text-green" : "text-red"}">${fmtPct(pnlPct, 1, true)} (${fmtSek(pnl, true)})</div>
            </div>
          </div>
        </div>
      `;
    }

    const vLabels = [
      ["ocf", "Kassaflöde (OCF/EBIT)"],
      ["dilution", "Utspädning (12m)"],
      ["shorting", "Blankningstrend 30d"],
      ["mar", "MAR-händelser"],
      ["liquidity", "Likviditet"]
    ];
    const vetoHtml = vLabels.map(([k, lbl]) => {
      const it = c.veto?.[k] || { ok: true, text: "OK" };
      return `<div class="veto-row ${it.ok ? "" : "fail"}"><span>${lbl}</span><strong class="num ${it.ok ? "text-green" : "text-red"}">${it.ok ? "✓" : "✕"} ${esc(it.text)}</strong></div>`;
    }).join("");

    const sigHtml = c.signals
      ? Object.values(c.signals).map(s => `
          <div class="sig-card ${s.status || "yellow"}">
            <div class="text-muted" style="font-size:11px; font-weight:700;">${esc(s.label)}</div>
            <div style="margin-top:2px; font-weight:600;">${esc(s.value)}</div>
          </div>
        `).join("")
      : "";

    const bearHtml = (c.bearCase || []).map((b, i) => `<div class="bear-item"><strong class="text-red">#${i + 1}</strong> ${esc(b)}</div>`).join("");

    const flagsHtml = (c.redFlags || []).length
      ? c.redFlags.map(f => `
          <div class="flag-item ${f.severity === "Hög" ? "high" : ""}">
            <strong>${esc(f.title)}</strong> <span class="text-muted">(${esc(f.severity)})</span>
            <div style="margin-top:2px;">${esc(f.note)}</div>
            ${f.quote ? `<div class="quote"><span class="num" style="color:var(--blue);">${esc(f.source)}</span> — "${esc(f.quote)}"</div>` : ""}
          </div>
        `).join("")
      : `<div class="text-muted" style="font-size:13px;">Inga redovisningsvarningar noterade.</div>`;

    const insHtml = (c.insiderTrades || []).length
      ? c.insiderTrades.map(t => `
          <div class="event-row">
            <span><span class="num text-muted">${esc(t.date)}</span> · ${esc(t.person)} <span class="text-muted">(${esc(t.role)})</span></span>
            <strong class="num ${t.amountSek >= 0 ? "text-green" : "text-red"}">${fmtSek(t.amountSek, true)}</strong>
          </div>
        `).join("")
      : `<div class="text-muted" style="font-size:13px;">Inga registrerade insynsaffärer senaste 30 dagarna.</div>`;

    const marHtml = (c.marEvents || []).length
      ? c.marEvents.map(ev => `
          <div class="event-row">
            <span><span class="num text-muted">${esc(ev.date)}</span> · ${ev.url ? `<a href="${esc(ev.url)}" target="_blank" rel="noopener noreferrer" class="inline-link">${esc(ev.title)} ↗</a>` : esc(ev.title)}</span>
          </div>
        `).join("")
      : `<div class="text-muted" style="font-size:13px;">Inga färska MAR-pressmeddelanden i flödet.</div>`;

    const savedNote = userState.notes[c.id] || "";

    document.getElementById("deepBody").innerHTML = `
      <div class="deep-block">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:14px; flex-wrap:wrap;">
          ${headerBadge}
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            ${owned
              ? `<button class="btn btn-sm" id="deepEditBtn" type="button">Redigera innehav</button>
                 <button class="btn btn-sm btn-danger" id="deepSellBtn" type="button">Sälj</button>`
              : (c.vetoOk !== false ? `<button class="btn btn-sm btn-primary" id="deepBuyBtn" type="button">Markera som köpt</button>` : "")
            }
          </div>
        </div>

        <div class="deep-price-bar">
          <div class="deep-price-big num">${fmtNum(c.currentPrice, 2)} <span style="font-size:14px; font-weight:600; color:var(--text-muted);">kr</span></div>
          <div class="deep-perf-pills">${perfPills}</div>
        </div>

        <div class="price-chart-box" id="detailChartContainer"></div>
        <div class="ai-summary-bar">
          <span class="ai-meta-tag ${c.aiUpdatedAt ? "is-gemini" : ""}">${c.aiUpdatedAt ? `Gemini AI · ${esc(fmtDateSv(c.aiUpdatedAt))}` : "Regelbaserad sammanfattning"}</span>
          <button class="btn btn-sm" id="deepAiBtn" type="button">${c.aiUpdatedAt ? "Uppdatera AI-analys" : "Kör Gemini AI-analys"}</button>
        </div>
        <p style="font-size:14px; color:var(--text-secondary); margin-top:4px; line-height:1.6;">${esc(c.aiSummary || "")}</p>
      </div>

      ${positionHtml}

      <div class="deep-block">
        <div class="deep-label">Kvällsorder-kalkylator</div>
        <div class="order-box">
          <div style="font-size:13px;">Lägg limitorder på kvällen (+0,5 % över stängning) och håll max <strong>${userState.settings.maxPositionPct} %</strong> av testkapitalet per bolag.</div>
          <div class="order-grid">
            <div>
              <div class="pos-stat-label">Limitkurs (+0,5 %)</div>
              <div class="pos-stat-val num text-green">${fmtNum(limitPrice, 2)} kr</div>
            </div>
            <div>
              <div class="pos-stat-label">Max orderbelopp</div>
              <div class="pos-stat-val num">${fmtSek(maxOrderSek)}</div>
            </div>
            <div>
              <div class="pos-stat-label">Rek. antal aktier</div>
              <div class="pos-stat-val num">${recShares} st</div>
            </div>
          </div>
        </div>
      </div>

      <div class="deep-block">
        <div class="deep-label">5-stegs spärrfilter (Veto) &amp; 6-delat underlag</div>
        <div class="veto-list">${vetoHtml}</div>
        <div class="sig-grid">${sigHtml}</div>
      </div>

      <div class="deep-block">
        <div class="deep-label">Tvingande Bear Case</div>
        <div class="bear-box">${bearHtml || '<div class="text-muted">Inget Bear Case registrerat.</div>'}</div>
      </div>

      <div class="deep-block">
        <div class="deep-label">Interaktiv Reverse DCF-kalkylator ${c.fcfPerShare > 0 ? `<span class="num text-muted" style="font-weight:500;">(FCF/aktie: ${fmtNum(c.fcfPerShare, 2)} kr)</span>` : ""}</div>
        <div class="dcf-card">
          ${c.fcfPerShare > 0 ? `
            <div class="slider-wrap">
              <div class="slider-head"><span>Avkastningskrav / WACC</span><span class="num" id="dcfWaccVal">10,0 %</span></div>
              <input type="range" id="dcfWacc" min="6" max="15" step="0.5" value="10" />
            </div>
            <div class="slider-wrap">
              <div class="slider-head"><span>Evig tillväxt (efter år 10)</span><span class="num" id="dcfTermVal">2,50 %</span></div>
              <input type="range" id="dcfTerm" min="1" max="4" step="0.25" value="2.5" />
            </div>
            <div class="slider-wrap">
              <div class="slider-head"><span>Din förväntade tillväxt (10 år)</span><span class="num" id="dcfOwnVal">10,0 %</span></div>
              <input type="range" id="dcfOwn" min="0" max="25" step="0.5" value="${Math.max(0, Math.min(25, Math.round(c.histGrowth || 10)))}" />
            </div>
            <div class="dcf-grid" id="dcfOut"></div>
            <div class="dcf-bar-wrap" id="dcfBar"></div>
          ` : `<div class="text-muted" style="font-size:13px;">Positivt fritt kassaflöde per aktie (FCF/aktie) saknas för DCF-beräkning (vanligt för investmentbolag eller tillväxtbolag med höga investeringar).</div>`}
        </div>
      </div>

      <div class="deep-block">
        <div class="deep-label">Retorikdiff &amp; Redovisningsvarningar</div>
        <p style="font-size:13.5px; color:var(--text-secondary); margin-bottom:10px;">${esc(c.rhetoricDiff || "Ingen retorikdiff registrerad.")}</p>
        ${flagsHtml}
      </div>

      <div class="deep-block">
        <div class="deep-label">FI-insynshandel (senaste 30 dagarna)</div>
        <div>${insHtml}</div>
      </div>

      <div class="deep-block">
        <div class="deep-label">Senaste MAR-nyheter (MFN)</div>
        <div>${marHtml}</div>
      </div>

      <div class="deep-block">
        <div class="deep-label">Egna anteckningar</div>
        <textarea id="deepNoteInput" placeholder="Skriv din egen tes, målkurs eller bevakningspunkter inför nästa rapport...">${esc(savedNote)}</textarea>
      </div>
    `;

    // Rendera interaktiv graf
    renderDetailChart(document.getElementById("detailChartContainer"), c.priceHistory, owned ? holding.buyPrice : null);

    // Reverse DCF-lyssnare
    if (c.fcfPerShare > 0) {
      const updateDcf = () => {
        const wacc = parseFloat(document.getElementById("dcfWacc").value);
        const term = parseFloat(document.getElementById("dcfTerm").value);
        const own = parseFloat(document.getElementById("dcfOwn").value);
        document.getElementById("dcfWaccVal").textContent = fmtNum(wacc, 1) + " %";
        document.getElementById("dcfTermVal").textContent = fmtNum(term, 2) + " %";
        document.getElementById("dcfOwnVal").textContent = fmtNum(own, 1) + " %";
        const imp = calcImpliedGrowth(c.currentPrice, c.fcfPerShare, wacc, term);
        const fair = calcDcfFairValue(c.fcfPerShare, own / 100, wacc / 100, term / 100);
        const mos = fair && c.currentPrice > 0 ? ((fair - c.currentPrice) / fair) * 100 : null;
        document.getElementById("dcfOut").innerHTML = `
          <div class="dcf-stat">
            <div class="text-muted" style="font-size:11px;">Marknaden prisar in (10 år)</div>
            <div class="num ${imp !== null && imp < (c.histGrowth || 0) ? "text-green" : "text-red"}" style="font-size:18px; font-weight:700;">${imp !== null ? fmtPct(imp, 1) : "–"}</div>
            <div class="text-muted" style="font-size:11px;">Hist. tillväxt: ${fmtPct(c.histGrowth, 1)}</div>
          </div>
          <div class="dcf-stat">
            <div class="text-muted" style="font-size:11px;">Motiverad kurs (ditt estimat)</div>
            <div class="num" style="font-size:18px; font-weight:700;">${fair !== null ? fmtNum(fair, 2) + " kr" : "–"}</div>
            <div class="num ${mos !== null && mos > 0 ? "text-green" : "text-red"}" style="font-size:11.5px; font-weight:600;">Säkerhetsmarginal: ${mos !== null ? fmtPct(mos, 1, true) : "–"}</div>
          </div>
        `;
        const clampedMos = mos !== null ? Math.max(0, Math.min(100, 50 + mos)) : 50;
        document.getElementById("dcfBar").innerHTML = `
          <div class="dcf-bar-labels"><span>Övervärderad</span><span>Säkerhetsmarginal</span><span>Rabatt</span></div>
          <div class="dcf-bar-track"><div class="dcf-bar-fill" style="width:${clampedMos.toFixed(0)}%; background:${mos !== null && mos >= 0 ? "var(--green)" : "var(--red)"};"></div></div>
        `;
      };
      ["dcfWacc", "dcfTerm", "dcfOwn"].forEach(id => { document.getElementById(id).oninput = updateDcf; });
      updateDcf();
    }

    // Spara anteckning löpande
    const noteEl = document.getElementById("deepNoteInput");
    noteEl.addEventListener("input", () => {
      userState.notes[c.id] = noteEl.value;
      saveUserState();
    });

    // Kör Gemini AI-analys för detta bolag
    const aiBtn = document.getElementById("deepAiBtn");
    if (aiBtn) {
      aiBtn.onclick = async () => {
        const { key } = getGeminiKeyInfo();
        if (!key) {
          closeAllModals();
          switchTab("engine");
          const inp = document.getElementById("geminiKeyInput");
          if (inp) { inp.focus(); inp.scrollIntoView({ behavior: "smooth", block: "center" }); }
          toast("Lägg först in din Gemini API-nyckel under Datamotor.");
          return;
        }
        aiBtn.disabled = true;
        aiBtn.textContent = "Analyserar...";
        try {
          await callGeminiForCompany(c);
          toast(`AI-analys klar för ${c.name}.`);
          if (activeDeepId === c.id) openDeep(c.id);
        } catch (err) {
          toast("Gemini-fel: " + (err.message || "Kunde inte analysera."));
          aiBtn.disabled = false;
          aiBtn.textContent = c.aiUpdatedAt ? "Uppdatera AI-analys" : "Kör Gemini AI-analys";
        }
      };
    }

    // Knappar i drawer
    if (owned) {
      document.getElementById("deepEditBtn").onclick = () => {
        closeAllModals();
        openBuyModal(c.id, true);
      };
      document.getElementById("deepSellBtn").onclick = () => {
        closeAllModals();
        openSellModal(c.id);
      };
    } else if (c.vetoOk !== false) {
      document.getElementById("deepBuyBtn").onclick = () => {
        closeAllModals();
        openBuyModal(c.id, false);
      };
    }

    document.getElementById("deepBackdrop").classList.add("open");
  }

  /* ==========================================================================
     10. MODALER & INTERAKTION
     ========================================================================== */
  function closeAllModals() {
    ["deepBackdrop", "buyBackdrop", "sellBackdrop", "manualBackdrop", "logBackdrop"].forEach(id => {
      document.getElementById(id).classList.remove("open");
    });
    activeDeepId = null;
  }

  function openBuyModal(id, isEdit = false) {
    const c = getCompany(id);
    if (!c) return;
    const existing = getHolding(id);
    const maxOrderSek = (Number(userState.settings.testCapital) || 50000) * ((Number(userState.settings.maxPositionPct) || 10) / 100);
    const defaultShares = c.currentPrice > 0 ? Math.max(1, Math.floor(maxOrderSek / c.currentPrice)) : 50;

    document.getElementById("buyId").value = c.id;
    document.getElementById("buyMode").value = isEdit ? "edit" : "new";
    document.getElementById("buyTitle").textContent = isEdit ? `Redigera — ${c.name}` : `Köpt — ${c.name}`;
    document.getElementById("buySubmitBtn").textContent = isEdit ? "Spara ändringar" : "Bekräfta köp";
    document.getElementById("buyPrice").value = (isEdit && existing ? existing.buyPrice : c.currentPrice).toFixed(2);
    document.getElementById("buyShares").value = isEdit && existing ? existing.shares : defaultShares;
    document.getElementById("buyDate").value = (isEdit && existing && existing.buyDate) ? existing.buyDate : todayIso();

    const updateCalc = () => {
      const p = parseFloat(document.getElementById("buyPrice").value) || 0;
      const s = parseInt(document.getElementById("buyShares").value, 10) || 0;
      document.getElementById("buyCalcHint").textContent = `Totalt köpbelopp: ${fmtSek(p * s)} (${s} st × ${fmtNum(p, 2)} kr)`;
    };
    document.getElementById("buyPrice").oninput = updateCalc;
    document.getElementById("buyShares").oninput = updateCalc;
    updateCalc();

    document.getElementById("buyBackdrop").classList.add("open");
  }

  function openSellModal(id) {
    const c = getCompany(id);
    const h = getHolding(id);
    if (!c || !h) return;
    document.getElementById("sellId").value = c.id;
    document.getElementById("sellTitle").textContent = `Sälj — ${c.name}`;
    document.getElementById("sellPrice").value = c.currentPrice.toFixed(2);
    const autoOmx = calcBenchmarkReturnSince(h.buyDate);
    document.getElementById("sellOmx").value = autoOmx !== null ? autoOmx.toFixed(1) : "0.0";

    const updateCalc = () => {
      const sp = parseFloat(document.getElementById("sellPrice").value) || 0;
      const retPct = h.buyPrice > 0 ? ((sp - h.buyPrice) / h.buyPrice) * 100 : 0;
      const pnlSek = (sp - h.buyPrice) * (h.shares || 0);
      document.getElementById("sellCalcHint").innerHTML = `Utfall: <strong class="${pnlSek >= 0 ? "text-green" : "text-red"}">${fmtPct(retPct, 1, true)} (${fmtSek(pnlSek, true)})</strong>`;
    };
    document.getElementById("sellPrice").oninput = updateCalc;
    updateCalc();

    document.getElementById("sellBackdrop").classList.add("open");
  }

  function openManualModal() {
    const pick = document.getElementById("manPick");
    const unowned = appData.companies
      .filter(c => !isOwned(c.id))
      .sort((a, b) => a.name.localeCompare(b.name, "sv"));
    pick.innerHTML = `<option value="">— Lägg till eget bolag —</option>` + unowned.map(c =>
      `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.ticker)}) — ${fmtNum(c.currentPrice, 2)} kr</option>`
    ).join("");
    pick.value = "";
    ["manName", "manTicker", "manBuy", "manCur"].forEach(id => { document.getElementById(id).value = ""; });
    document.getElementById("manShares").value = 50;
    document.getElementById("manualBackdrop").classList.add("open");
  }

  function openLogModal(editId = "") {
    const it = editId ? appData.outcomeLog.find(x => x.id === editId) : null;
    document.getElementById("logEditId").value = it ? it.id : "";
    document.getElementById("logModalTitle").textContent = it ? "Ändra loggpost" : "Logga affär";
    document.getElementById("logCompany").value = it ? it.company : "";
    document.getElementById("logDate").value = it && it.date ? it.date : todayIso();
    document.getElementById("logEntry").value = it ? it.entryPrice : "";
    document.getElementById("logCurrent").value = it ? it.currentPrice : "";
    document.getElementById("logOmx").value = it ? it.omxsgiReturn : "0.0";
    document.getElementById("logStatus").value = it ? it.status : "Öppen";
    document.getElementById("btnDeleteLog").style.display = it ? "inline-flex" : "none";
    document.getElementById("logBackdrop").classList.add("open");
  }

  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll("[data-tab]").forEach(btn => {
      const match = btn.getAttribute("data-tab") === tab;
      btn.classList.toggle("active", match);
      btn.setAttribute("aria-selected", match ? "true" : "false");
    });
    document.querySelectorAll(".tab-panel").forEach(p => {
      p.classList.toggle("active", p.id === "tab-" + tab);
    });
    const wide = tab !== "overview";
    document.getElementById("mainContainer").classList.toggle("wide", wide);
    document.getElementById("headerInner").classList.toggle("wide", wide);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function bindCompanyClicks() {
    document.querySelectorAll("[data-deep]").forEach(el => {
      el.onclick = () => openDeep(el.getAttribute("data-deep"));
    });
    document.querySelectorAll("[data-buy]").forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        openBuyModal(btn.getAttribute("data-buy"), false);
      };
    });
  }

  function renderAll() {
    renderOverview();
    renderAllCompanies();
    renderLog();
    renderEngine();
  }

  /* ==========================================================================
     11. IMPORT / EXPORT (JSON, BACKUP & CSV)
     ========================================================================== */
  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function handleJsonUpload(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        // Kontrollera om det är en användarbackup eller dashboard_data.json
        if (parsed && parsed.type === "aktieradar_backup") {
          userState = {
            hasCustomState: true,
            holdings: Array.isArray(parsed.holdings) ? parsed.holdings : [],
            outcomeLog: Array.isArray(parsed.outcomeLog) ? parsed.outcomeLog : [],
            customCompanies: Array.isArray(parsed.customCompanies) ? parsed.customCompanies : [],
            notes: parsed.notes || {},
            settings: { ...userState.settings, ...(parsed.settings || {}) }
          };
          applyTheme(userState.settings.theme);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(userState));
          fetchLiveData(false);
          toast("Importerade säkerhetskopia.");
          return;
        }
        const valid = validateData(parsed);
        isDemoMode = valid.source === "demo";
        appData = mergeUserState(valid, isDemoMode);
        renderAll();
        toast(`Laddade ${file.name} (${appData.companies.length} bolag).`);
      } catch (err) {
        toast("Ogiltig JSON-fil: " + err.message);
      }
    };
    reader.readAsText(file, "UTF-8");
  }

  /* ==========================================================================
     12. INIT & EVENT LISTENERS
     ========================================================================== */
  document.addEventListener("DOMContentLoaded", () => {
    loadLocalState();
    applyTheme(userState.settings.theme);

    // Fliknavigering (desktop + mobil)
    document.querySelectorAll("[data-tab]").forEach(btn => {
      btn.onclick = () => switchTab(btn.getAttribute("data-tab"));
    });

    // Tema & Refresh
    document.getElementById("btnThemeToggle").onclick = () => {
      applyTheme(userState.settings.theme === "dark" ? "light" : "dark");
      if (appData) saveUserState();
    };
    document.getElementById("btnRefreshData").onclick = () => fetchLiveData(true);
    document.getElementById("btnEngineRefresh").onclick = () => fetchLiveData(true);

    // Screener sök, filter, sortering
    document.getElementById("allSearch").oninput = renderAllCompanies;
    document.getElementById("allSort").onchange = (e) => {
      screenerSort = e.target.value;
      renderAllCompanies();
    };
    document.querySelectorAll("#screenerFilters [data-filter]").forEach(ch => {
      ch.onclick = () => {
        screenerFilter = ch.getAttribute("data-filter");
        document.querySelectorAll("#screenerFilters [data-filter]").forEach(x => x.classList.toggle("active", x === ch));
        renderAllCompanies();
      };
    });

    // Inställningar (Testkapital & Max %)
    document.getElementById("setCapital").oninput = (e) => {
      const val = parseFloat(e.target.value);
      if (Number.isFinite(val) && val >= 1000) {
        userState.settings.testCapital = val;
        updateSettingHint();
        saveUserState();
      }
    };
    document.getElementById("setMaxPct").oninput = (e) => {
      const val = parseFloat(e.target.value);
      if (Number.isFinite(val) && val >= 1 && val <= 100) {
        userState.settings.maxPositionPct = val;
        updateSettingHint();
        saveUserState();
      }
    };

    // Spara / ta bort lokal Gemini API-nyckel (samma upplägg som Matlistan)
    document.getElementById("btnSaveGeminiKey").onclick = () => {
      const val = (document.getElementById("geminiKeyInput").value || "").trim();
      if (!val) {
        toast("Klistra in din Gemini API-nyckel först.");
        return;
      }
      saveGeminiKey(val);
      renderGeminiKeyUi();
      toast("Gemini API-nyckel sparad lokalt.");
    };

    document.getElementById("btnRemoveGeminiKey").onclick = () => {
      saveGeminiKey("");
      document.getElementById("geminiKeyInput").value = "";
      renderGeminiKeyUi();
      toast("Gemini API-nyckel borttagen från Aktieradar.");
    };

    document.getElementById("btnRunBatchAi").onclick = () => runBatchAi(document.getElementById("btnRunBatchAi"), true);
    document.getElementById("btnOverviewRunAi").onclick = () => runBatchAi(document.getElementById("btnOverviewRunAi"), false);

    // Backup & JSON
    const fi = document.getElementById("jsonFileInput");
    const bi = document.getElementById("backupFileInput");
    document.getElementById("btnLoadJson").onclick = () => fi.click();
    fi.onchange = (e) => { if (e.target.files[0]) handleJsonUpload(e.target.files[0]); fi.value = ""; };
    document.getElementById("btnImportBackup").onclick = () => bi.click();
    bi.onchange = (e) => { if (e.target.files[0]) handleJsonUpload(e.target.files[0]); bi.value = ""; };

    document.getElementById("btnExportBackup").onclick = () => {
      const payload = {
        type: "aktieradar_backup",
        exportedAt: new Date().toISOString(),
        holdings: appData.holdings,
        outcomeLog: appData.outcomeLog,
        customCompanies: appData.companies.filter(c => String(c.id).startsWith("custom-")),
        notes: userState.notes,
        settings: userState.settings
      };
      downloadFile(JSON.stringify(payload, null, 2), `aktieradar_backup_${todayIso()}.json`, "application/json");
      toast("Exporterade säkerhetskopia.");
    };

    document.getElementById("btnExportJson").onclick = () => {
      downloadFile(JSON.stringify(appData, null, 2), "dashboard_data.json", "application/json");
      toast("Exporterade dashboard_data.json.");
    };

    document.getElementById("btnResetDemo").onclick = () => {
      if (!confirm("Återställa dina lokala innehav, loggposter och anteckningar?")) return;
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LEGACY_KEY);
      userState = {
        hasCustomState: false,
        holdings: [],
        outcomeLog: [],
        customCompanies: [],
        notes: {},
        aiCache: {},
        settings: { testCapital: 50000, maxPositionPct: 10, theme: userState.settings.theme }
      };
      fetchLiveData(false);
      toast("Återställde lokala ändringar.");
    };

    // CSV-export av utfallslogg
    document.getElementById("btnExportCsv").onclick = () => {
      const header = "Datum;Bolag;Status;Köpkurs;Nu/Säljkurs;Utfall %;OMX %;Alfa pp";
      const lines = (appData.outcomeLog || []).map(l => {
        const ret = l.entryPrice > 0 ? ((l.currentPrice - l.entryPrice) / l.entryPrice) * 100 : 0;
        const omx = Number(l.omxsgiReturn || 0);
        const alpha = ret - omx;
        return [l.date, `"${String(l.company).replace(/"/g, '""')}"`, l.status, l.entryPrice.toFixed(2), l.currentPrice.toFixed(2), ret.toFixed(1), omx.toFixed(1), alpha.toFixed(1)].join(";");
      });
      downloadFile("\uFEFF" + [header, ...lines].join("\n"), `aktieradar_utfallslogg_${todayIso()}.csv`, "text/csv;charset=utf-8");
      toast("Exporterade utfallslogg som CSV.");
    };

    // Drag & Drop JSON
    let dc = 0;
    const ov = document.getElementById("dropOverlay");
    window.addEventListener("dragenter", e => { e.preventDefault(); dc++; ov.classList.add("active"); });
    window.addEventListener("dragleave", e => { e.preventDefault(); dc--; if (dc <= 0) { dc = 0; ov.classList.remove("active"); } });
    window.addEventListener("dragover", e => e.preventDefault());
    window.addEventListener("drop", e => {
      e.preventDefault();
      dc = 0;
      ov.classList.remove("active");
      if (e.dataTransfer?.files?.[0]) handleJsonUpload(e.dataTransfer.files[0]);
    });

    // Stäng modaler (klick utanför + knappar + Escape)
    ["deepBackdrop", "buyBackdrop", "sellBackdrop", "manualBackdrop", "logBackdrop"].forEach(id => {
      document.getElementById(id).onclick = (e) => { if (e.target.id === id) closeAllModals(); };
    });
    ["btnCloseDeep", "btnCloseBuy", "btnCancelBuy", "btnCloseSell", "btnCancelSell", "btnCloseManual", "btnCancelManual", "btnCloseLogModal", "btnCancelLogModal"].forEach(id => {
      document.getElementById(id).onclick = closeAllModals;
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeAllModals();
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        switchTab("all");
        document.getElementById("allSearch").focus();
      }
    });

    // Köp / Redigera innehav
    document.getElementById("buyForm").onsubmit = (e) => {
      e.preventDefault();
      const id = document.getElementById("buyId").value;
      const mode = document.getElementById("buyMode").value;
      const c = getCompany(id);
      if (!c) return;
      const buyPrice = parseFloat(document.getElementById("buyPrice").value);
      const shares = parseInt(document.getElementById("buyShares").value, 10) || 1;
      const buyDate = document.getElementById("buyDate").value || todayIso();

      if (mode === "edit") {
        const h = getHolding(id);
        if (h) {
          h.buyPrice = buyPrice;
          h.shares = shares;
          h.buyDate = buyDate;
        }
        const openLog = appData.outcomeLog.find(l => l.companyId === id && l.status === "Öppen");
        if (openLog) {
          openLog.entryPrice = buyPrice;
          openLog.date = buyDate;
          const autoOmx = calcBenchmarkReturnSince(buyDate);
          if (autoOmx !== null) openLog.omxsgiReturn = autoOmx;
        }
        saveUserState();
        closeAllModals();
        renderAll();
        toast(`Uppdaterade innehavet i ${c.name}.`);
      } else {
        if (c.vetoOk !== false) c.action = "BEHÅLL";
        appData.holdings.unshift({ companyId: c.id, buyPrice, shares, buyDate });
        const autoOmx = calcBenchmarkReturnSince(buyDate);
        appData.outcomeLog.unshift({
          id: "log-" + Date.now(),
          date: buyDate,
          companyId: c.id,
          company: c.name,
          status: "Öppen",
          entryPrice: buyPrice,
          currentPrice: c.currentPrice,
          omxsgiReturn: autoOmx !== null ? autoOmx : 0.0
        });
        saveUserState();
        closeAllModals();
        renderAll();
        toast(`${c.name} flyttad till Mina innehav.`);
      }
    };

    // Sälj innehav
    document.getElementById("sellForm").onsubmit = (e) => {
      e.preventDefault();
      const id = document.getElementById("sellId").value;
      const c = getCompany(id);
      const idx = appData.holdings.findIndex(h => h.companyId === id);
      if (!c || idx === -1) return;
      const h = appData.holdings[idx];
      const sellPrice = parseFloat(document.getElementById("sellPrice").value);
      const omx = parseFloat(document.getElementById("sellOmx").value);
      appData.holdings.splice(idx, 1);

      const openLog = appData.outcomeLog.find(l => l.companyId === id && l.status === "Öppen");
      if (openLog) {
        openLog.currentPrice = sellPrice;
        openLog.omxsgiReturn = omx;
        openLog.status = "Stängd";
      } else {
        appData.outcomeLog.unshift({
          id: "log-" + Date.now(),
          date: h.buyDate || todayIso(),
          companyId: c.id,
          company: c.name,
          status: "Stängd",
          entryPrice: h.buyPrice,
          currentPrice: sellPrice,
          omxsgiReturn: omx
        });
      }
      saveUserState();
      closeAllModals();
      renderAll();
      toast(`${c.name} såld och loggad i utfallsloggen.`);
    };

    // Lägg till eget eller bevakat innehav
    document.getElementById("btnAddManual").onclick = openManualModal;
    document.getElementById("btnQuickAddHolding").onclick = openManualModal;
    document.getElementById("manPick").onchange = (e) => {
      const c = getCompany(e.target.value);
      if (!c) return;
      document.getElementById("manName").value = c.name;
      document.getElementById("manTicker").value = c.ticker;
      document.getElementById("manBuy").value = c.currentPrice.toFixed(2);
      document.getElementById("manCur").value = c.currentPrice.toFixed(2);
    };

    document.getElementById("manualForm").onsubmit = (e) => {
      e.preventDefault();
      const pickedId = document.getElementById("manPick").value;
      const name = document.getElementById("manName").value.trim();
      const ticker = document.getElementById("manTicker").value.trim().toUpperCase();
      const buyPrice = parseFloat(document.getElementById("manBuy").value);
      const curPrice = parseFloat(document.getElementById("manCur").value);
      const shares = parseInt(document.getElementById("manShares").value, 10) || 1;
      const today = todayIso();

      let targetId = pickedId;
      if (targetId && getCompany(targetId)) {
        const c = getCompany(targetId);
        if (c.vetoOk !== false) c.action = "BEHÅLL";
      } else {
        targetId = "custom-" + Date.now();
        appData.companies.push({
          id: targetId,
          name,
          ticker,
          sector: "Eget innehav",
          currentPrice: curPrice,
          buyScore: 70,
          action: "BEHÅLL",
          vetoOk: true,
          aiSummary: "Manuellt tillagt innehav. Lägg till bolaget i watchlist.json på GitHub för automatisk kurs- och signalbevakning.",
          fcfPerShare: 0,
          histGrowth: 0,
          priceHistory: [],
          veto: {},
          signals: {},
          rhetoricDiff: "",
          redFlags: [],
          bearCase: ["Manuellt tillagt bolag — lägg till i watchlist.json för automatisk analys."],
          insiderTrades: [],
          marEvents: []
        });
      }

      appData.holdings.unshift({ companyId: targetId, buyPrice, shares, buyDate: today });
      appData.outcomeLog.unshift({
        id: "log-" + Date.now(),
        date: today,
        companyId: targetId,
        company: name,
        status: "Öppen",
        entryPrice: buyPrice,
        currentPrice: curPrice,
        omxsgiReturn: 0.0
      });
      saveUserState();
      closeAllModals();
      renderAll();
      toast(`${name} tillagd i Mina innehav.`);
    };

    // Utfallslogg formulär
    document.getElementById("btnNewLog").onclick = () => openLogModal("");
    document.getElementById("btnDeleteLog").onclick = () => {
      const id = document.getElementById("logEditId").value;
      if (!id) return;
      appData.outcomeLog = appData.outcomeLog.filter(x => x.id !== id);
      saveUserState();
      closeAllModals();
      renderLog();
      toast("Tog bort loggpost.");
    };
    document.getElementById("logForm").onsubmit = (e) => {
      e.preventDefault();
      const id = document.getElementById("logEditId").value;
      const payload = {
        company: document.getElementById("logCompany").value.trim(),
        date: document.getElementById("logDate").value || todayIso(),
        entryPrice: parseFloat(document.getElementById("logEntry").value),
        currentPrice: parseFloat(document.getElementById("logCurrent").value),
        omxsgiReturn: parseFloat(document.getElementById("logOmx").value),
        status: document.getElementById("logStatus").value
      };
      if (id) {
        const it = appData.outcomeLog.find(x => x.id === id);
        if (it) Object.assign(it, payload);
      } else {
        appData.outcomeLog.unshift({ id: "log-" + Date.now(), companyId: "", ...payload });
      }
      saveUserState();
      closeAllModals();
      renderLog();
      toast("Utfallsloggen uppdaterad.");
    };

    fetchLiveData(false);
  });
})();
