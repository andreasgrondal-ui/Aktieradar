#!/usr/bin/env python3
"""
update_data.py — 0-kronors datamotor för Aktieradar.

Hämtar:
  - Finansinspektionen (FI) Insynshandel (CSV, senaste 30 dagarna)
  - Finansinspektionen (FI) Blankningsregistret (XLSX + historisk diff via short_snapshots.json)
  - MFN RSS (MAR-händelser, flaggningar, återköp, avhopp)
  - Yahoo Finance (yfinance): 6 månaders kurshistorik, likviditet, kassaflöde, utspädning, OMXS30 benchmark
  - Valfri Gemini API (GEMINI_API_KEY) för AI-sammanfattning och Bear Case

Skriver dashboard_data.json som läses direkt av webbappen.
"""
import io
import json
import math
import os
import re
from datetime import datetime, timezone
from pathlib import Path

import feedparser
import pandas as pd
import requests
import yfinance as yf

ROOT = Path(__file__).resolve().parent
WATCHLIST_FILE = ROOT / "watchlist.json"
SNAPSHOT_FILE = ROOT / "short_snapshots.json"
OUTPUT_FILE = ROOT / "dashboard_data.json"

FI_INSIDER_CSV = (
    "https://marknadssok.fi.se/Publiceringsklient/sv-SE/Search/Search"
    "?SearchFunctionType=Insyn&button=export"
)
MFN_RSS_URL = "https://mfn.se/all/s.rss"
HEADERS = {"User-Agent": "Aktieradar-Privat/2.0 (+https://github.com/andreasgrondal-ui/Aktieradar)"}

FX_TO_SEK = {"SEK": 1.0, "EUR": 11.4, "USD": 10.7, "NOK": 0.99, "DKK": 1.53, "GBP": 13.5}


def parse_sv_float(val):
    if val is None or (isinstance(val, float) and math.isnan(val)):
        return None
    s = str(val).strip().replace("\xa0", "").replace(" ", "").replace(",", ".")
    s = re.sub(r"[^0-9.\-]", "", s)
    if not s or s in ("-", "."):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def calc_implied_growth(price, fcf_ps, wacc=0.10, g_term=0.025):
    if not price or price <= 0 or not fcf_ps or fcf_ps <= 0:
        return None
    lo, hi = -0.40, 1.20
    for _ in range(55):
        mid = (lo + hi) / 2.0
        pv, fcf = 0.0, fcf_ps
        for t in range(1, 11):
            fcf *= 1.0 + mid
            pv += fcf / ((1.0 + wacc) ** t)
        val = pv + ((fcf * (1.0 + g_term)) / (wacc - g_term)) / ((1.0 + wacc) ** 10)
        if val < price:
            lo = mid
        else:
            hi = mid
    return round(((lo + hi) / 2.0) * 100.0, 1)


def decode_fi_csv(raw_bytes):
    if raw_bytes.startswith((b"\xff\xfe", b"\xfe\xff")):
        return raw_bytes.decode("utf-16", errors="replace")
    # FI levererar ofta UTF-16-LE utan BOM (innehåller noll-bytes i början)
    if b"\x00" in raw_bytes[:200]:
        return raw_bytes.decode("utf-16-le", errors="replace").lstrip("\ufeff")
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return raw_bytes.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw_bytes.decode("latin-1", errors="replace")


def fetch_fi_insiders(days=30):
    try:
        r = requests.get(FI_INSIDER_CSV, headers=HEADERS, timeout=25)
        r.raise_for_status()
        text = decode_fi_csv(r.content)
        sep = ";" if text.count(";") >= text.count("\t") else "\t"
        df = pd.read_csv(io.StringIO(text), sep=sep, low_memory=False)
        dcol = next((c for c in df.columns if "Publiceringsdatum" in c or "Transaktionsdatum" in c), None)
        tcol = next((c for c in df.columns if "Karakt" in c), None)
        ecol = next((c for c in df.columns if "Emittent" in c), None)
        if not dcol or not tcol or not ecol:
            print(f"[WARN] FI Insynshandel oväntade kolumner: {list(df.columns)[:8]}")
            return pd.DataFrame()
        df["_dt"] = pd.to_datetime(df[dcol], errors="coerce")
        cutoff = pd.Timestamp.now() - pd.Timedelta(days=days)
        df = df[df["_dt"] >= cutoff].copy()
        df = df[df[tcol].astype(str).str.contains("Förvärv|Avyttring", case=False, na=False)]
        print(f"[OK] FI Insynshandel: {len(df)} transaktioner senaste {days} dagarna")
        return df
    except Exception as exc:
        print(f"[WARN] FI Insynshandel kunde inte hämtas: {exc}")
        return pd.DataFrame()


def extract_company_insiders(ins_df, fi_name):
    if ins_df is None or ins_df.empty:
        return [], 0.0, 0, False
    ecol = next((c for c in ins_df.columns if "Emittent" in c), None)
    pcol = next((c for c in ins_df.columns if "Person" in c), None)
    rcol = next((c for c in ins_df.columns if "Befattning" in c), None)
    tcol = next((c for c in ins_df.columns if "Karakt" in c), None)
    vcol = next((c for c in ins_df.columns if "Volym" in c), None)
    prcol = next((c for c in ins_df.columns if "Pris" in c), None)
    ccol = next((c for c in ins_df.columns if "Valuta" in c), None)
    if not ecol:
        return [], 0.0, 0, False

    key = fi_name.lower()
    sub = ins_df[ins_df[ecol].astype(str).str.lower().str.contains(re.escape(key), na=False)]
    if sub.empty:
        return [], 0.0, 0, False

    trades = []
    net_sek = 0.0
    buyers = set()
    c_suite_buy = False

    for _, row in sub.sort_values("_dt", ascending=False).iterrows():
        typ = str(row.get(tcol, "")).strip()
        is_buy = "förvärv" in typ.lower()
        is_sell = "avyttring" in typ.lower()
        if not (is_buy or is_sell):
            continue
        vol = parse_sv_float(row.get(vcol)) if vcol else None
        prc = parse_sv_float(row.get(prcol)) if prcol else None
        cur = str(row.get(ccol, "SEK")).strip().upper() if ccol else "SEK"
        fx = FX_TO_SEK.get(cur, 1.0)
        amt = (vol * prc * fx) if (vol and prc) else 0.0
        signed = amt if is_buy else -amt
        net_sek += signed

        person = str(row.get(pcol, "Insynsperson")).strip() if pcol else "Insynsperson"
        role = str(row.get(rcol, "Ledning")).strip() if rcol else "Ledning"
        dt_str = row["_dt"].strftime("%Y-%m-%d") if pd.notna(row["_dt"]) else ""

        if is_buy:
            buyers.add(person.lower())
            rl = role.lower()
            if any(k in rl for k in ("vd", "verkställande", "ceo", "cfo", "finanschef", "ekonomichef")):
                c_suite_buy = True

        trades.append({
            "date": dt_str,
            "person": person[:45],
            "role": role[:36],
            "type": "Förvärv" if is_buy else "Avyttring",
            "amountSek": round(signed),
        })

    return trades[:8], round(net_sek), len(buyers), c_suite_buy


FI_SHORT_LANDING = "https://www.fi.se/sv/vara-register/fis-marknadsregister/blankning/"
FI_SHORT_PAGES = [
    (
        "https://www.fi.se/sv/vara-register/fis-marknadsregister/blankning/",
        "https://www.fi.se/sv/vara-register/fis-marknadsregister/blankning/register/",
    ),
    (
        "https://www.fi.se/en/our-registers/fis-marknadsregister/blankning/",
        "https://www.fi.se/en/our-registers/fis-marknadsregister/blankning/net-short-positions/",
    ),
]
FI_SHORT_XLSX_FALLBACKS = [
    "https://www.fi.se/BlankningsRegister/GetBlankningsregisterAggregat",
]


def parse_fi_short_table(html_text):
    """Extraherar alla rader ur FI:s #aktuella-tabell (Emittentens namn + Summa blankning %)."""
    from html.parser import HTMLParser

    class TableParser(HTMLParser):
        def __init__(self):
            super().__init__()
            self.in_target = False
            self.in_row = False
            self.in_cell = False
            self.is_header = False
            self.headers = []
            self.rows = []
            self.cur_row = []
            self.cur_cell = []

        def handle_starttag(self, tag, attrs):
            attr_map = dict(attrs)
            if tag == "table":
                tid = (attr_map.get("id") or "").lower()
                tcls = (attr_map.get("class") or "").lower()
                if tid == "aktuella" or "datatable" in tcls or not self.rows:
                    self.in_target = True
            elif self.in_target and tag == "tr":
                self.in_row = True
                self.cur_row = []
                self.is_header = False
            elif self.in_row and tag in ("td", "th"):
                self.in_cell = True
                self.cur_cell = []
                if tag == "th":
                    self.is_header = True

        def handle_endtag(self, tag):
            if tag == "table" and self.in_target:
                self.in_target = False
            elif self.in_row and tag in ("td", "th") and self.in_cell:
                self.in_cell = False
                txt = re.sub(r"\s+", " ", "".join(self.cur_cell)).strip()
                self.cur_row.append(txt)
            elif self.in_target and tag == "tr" and self.in_row:
                self.in_row = False
                if self.cur_row:
                    if self.is_header and not self.headers:
                        self.headers = self.cur_row
                    elif not self.is_header:
                        self.rows.append(self.cur_row)

        def handle_data(self, data):
            if self.in_cell:
                self.cur_cell.append(data)

    parser = TableParser()
    parser.feed(html_text)
    if not parser.rows:
        return {}

    name_idx = 0
    pct_idx = len(parser.rows[0]) - 1
    if parser.headers:
        for i, h in enumerate(parser.headers):
            hl = h.lower()
            if ("emittentens namn" in hl or "issuer name" in hl) or ("emittent" in hl and "lei" not in hl):
                name_idx = i
            if "%" in hl or "summa" in hl or "sum short" in hl:
                pct_idx = i

    parsed = {}
    for row in parser.rows:
        if len(row) <= max(name_idx, pct_idx):
            continue
        name = row[name_idx].strip().lower()
        val = parse_sv_float(row[pct_idx])
        if name and val is not None:
            parsed[name] = float(val)
    return parsed


def fetch_fi_shorting():
    current = {}
    browser_headers = {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "sv-SE,sv;q=0.9,en;q=0.8",
    }

    # 1. Primär metod: Hämta FI:s nya registersida (innehåller samtliga aggregerade positioner >= 0,1 % i #aktuella)
    for landing_url, register_url in FI_SHORT_PAGES:
        try:
            sess = requests.Session()
            sess.headers.update(browser_headers)
            sess.get(landing_url, timeout=20)
            r = sess.get(register_url, headers={"Referer": landing_url}, timeout=25)
            if r.ok and len(r.text) > 1000:
                parsed = parse_fi_short_table(r.text)
                if parsed:
                    current = parsed
                    print(f"[OK] FI Blankning (tabell): {len(current)} bolag från {register_url}")
                    break
                else:
                    print(f"[WARN] FI Blankning ({register_url}): status {r.status_code}, hittade 0 tabellrader")
            else:
                print(f"[WARN] FI Blankning ({register_url}): HTTP {r.status_code}")
        except Exception as exc:
            print(f"[WARN] FI Blankning ({register_url}): {exc}")

    # 2. Reservmetod: Om FI återställer aggregat-Excelfilen
    if not current:
        for url in FI_SHORT_XLSX_FALLBACKS:
            try:
                r = requests.get(url, headers=browser_headers, timeout=25)
                if not r.ok or len(r.content) < 500 or b"<html" in r.content[:400].lower():
                    continue
                raw = pd.read_excel(io.BytesIO(r.content), header=None)
                header_idx = 5
                for idx in range(min(15, len(raw))):
                    row_str = " ".join(str(x) for x in raw.iloc[idx].tolist()).lower()
                    if "emittent" in row_str or "position" in row_str or "%" in row_str:
                        header_idx = idx
                        break
                df = pd.read_excel(io.BytesIO(r.content), skiprows=header_idx)
                ncol = df.columns[0]
                pcol = next((c for c in df.columns if "%" in str(c) or "Summa" in str(c) or "Position" in str(c)), df.columns[1])
                for _, row in df.iterrows():
                    val = parse_sv_float(row[pcol])
                    name = str(row[ncol]).strip().lower()
                    if val is not None and name and name != "nan":
                        current[name] = float(val)
                if current:
                    print(f"[OK] FI Blankning (xlsx): {len(current)} bolag från {url}")
                    break
            except Exception as exc:
                print(f"[WARN] FI Blankning ({url}): {exc}")

    hist = {}
    if SNAPSHOT_FILE.exists():
        try:
            hist = json.loads(SNAPSHOT_FILE.read_text(encoding="utf-8"))
        except Exception:
            hist = {}

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    if current:
        hist[today] = current
        hist = {k: hist[k] for k in sorted(hist.keys())[-45:]}
        SNAPSHOT_FILE.write_text(json.dumps(hist, ensure_ascii=False), encoding="utf-8")

    keys = sorted(hist.keys())
    old_key = keys[0] if keys else today
    return {"current": current, "old": hist.get(old_key, {})}


def fetch_mfn_mar():
    try:
        feed = feedparser.parse(MFN_RSS_URL)
        items = []
        for e in feed.entries[:160]:
            pub = ""
            if getattr(e, "published_parsed", None):
                pub = datetime(*e.published_parsed[:3]).strftime("%Y-%m-%d")
            items.append({
                "date": pub,
                "title": str(e.get("title", "")).strip(),
                "url": str(e.get("link", "")).strip(),
            })
        return items
    except Exception as exc:
        print(f"[WARN] MFN RSS kunde inte hämtas: {exc}")
        return []


def fetch_benchmark():
    for sym, label in (("^OMX", "OMXS30"), ("^OMXSPI", "OMXSGI")):
        try:
            hist = yf.Ticker(sym).history(period="6mo")
            if hist is None or hist.empty or len(hist) < 10:
                continue
            closes = hist["Close"].dropna()
            last = float(closes.iloc[-1])
            c1m = float(closes.iloc[-22]) if len(closes) >= 22 else float(closes.iloc[0])
            c3m = float(closes.iloc[-65]) if len(closes) >= 65 else float(closes.iloc[0])
            step = max(1, len(closes) // 45)
            sampled = closes.iloc[::step]
            if sampled.index[-1] != closes.index[-1]:
                sampled = pd.concat([sampled, closes.iloc[[-1]]])
            series = [{"d": idx.strftime("%Y-%m-%d"), "c": round(float(v), 2)} for idx, v in sampled.items()]
            return {
                "name": label,
                "ticker": sym,
                "change1m": round(((last - c1m) / c1m) * 100.0, 1) if c1m > 0 else 0.0,
                "change3m": round(((last - c3m) / c3m) * 100.0, 1) if c3m > 0 else 0.0,
                "history": series,
            }
        except Exception as exc:
            print(f"[WARN] Benchmark {sym}: {exc}")
    return None


def calc_dilution_pct(tk):
    try:
        bs = tk.balance_sheet
        if bs is None or bs.empty or bs.shape[1] < 2:
            return None
        for row_name in ("Ordinary Shares Number", "Share Issued", "Common Stock Shares Outstanding"):
            if row_name in bs.index:
                vals = bs.loc[row_name].dropna()
                if len(vals) >= 2 and float(vals.iloc[1]) > 0:
                    cur = float(vals.iloc[0])
                    prev = float(vals.iloc[1])
                    return round(((cur - prev) / prev) * 100.0, 1)
    except Exception:
        pass
    return None


def maybe_gemini(payload):
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key:
        return {}
    try:
        from google import genai
        client = genai.Client(api_key=key)
        prompt = (
            "Du är en nykter nordisk aktieanalytiker. Returnera ENDAST giltig JSON med nycklarna: "
            "aiSummary (2 korta, konkreta meningar på svenska baserade på datan), "
            "bearCase (lista med exakt 3 korta motargument på svenska). Data: "
            + json.dumps(payload, ensure_ascii=False)
        )
        resp = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
            config={"response_mime_type": "application/json"},
        )
        return json.loads(resp.text)
    except Exception as exc:
        print(f"[WARN] Gemini API hoppades över: {exc}")
        return {}


def build_deterministic_summary(item, ocf_ratio, cur_s, s_diff, insider_buyers, net_insider_sek, veto_ok, implied, hist_g):
    parts = []
    if item.get("investmentCompany"):
        parts.append(f"Investmentbolag med blankning på {cur_s:.2f} % ({s_diff:+.2f} pp senaste 30d).")
    else:
        parts.append(f"Kassaflödeskonvertering (OCF/EBITDA) på {ocf_ratio:.0f} % och blankning på {cur_s:.2f} % ({s_diff:+.2f} pp).")
    if insider_buyers > 0 and net_insider_sek > 0:
        parts.append(f"Positiv insynssignal med {insider_buyers} köpare (+{net_insider_sek / 1e6:.2f} MSEK senaste 30d).")
    elif implied is not None and implied < hist_g:
        parts.append(f"Marknaden prisar in {implied:.1f} % FCF-tillväxt mot historiskt {hist_g:.1f} % — rimlig värdering.")
    else:
        parts.append("Klarar samtliga aktiva spärrfilter." if veto_ok else "Ett eller flera spärrfilter har löst ut — avvakta eller granska risker.")
    return " ".join(parts)


def build_deterministic_bear(item, implied, hist_g, cur_s, pe_ratio, dilution_pct):
    reasons = []
    if implied is not None:
        if implied > hist_g + 2:
            reasons.append(f"Marknaden prisar in {implied:.1f} % årlig FCF-tillväxt, högre än bolagets historiska takt ({hist_g:.1f} %).")
        else:
            reasons.append(f"Reverse DCF kräver {implied:.1f} % årlig kassaflödestillväxt i 10 år vid 10 % WACC.")
    else:
        reasons.append("Fritt kassaflöde ger inte entydigt DCF-stöd — bedöm substansvärde och skuldsättning manuellt.")
    if cur_s >= 0.5:
        reasons.append(f"Aktien har registrerad blankning på {cur_s:.2f} %, vilket indikerar skepsis hos korta aktörer.")
    elif pe_ratio and pe_ratio > 26:
        reasons.append(f"Värderingen (P/E {pe_ratio:.1f}) lämnar begränsad marginal för tillfälliga vinstmissar.")
    else:
        reasons.append("Konjunkturavmattning eller marginalpress i kärnsegmentet kan dämpa vinsttillväxten.")
    if dilution_pct is not None and dilution_pct > 2.0:
        reasons.append(f"Aktieantalet ökade med +{dilution_pct:.1f} % senaste året, vilket späder ut befintliga aktieägare.")
    else:
        reasons.append("Kontrollera alltid senaste kvartalsrapporten (kassaflöde, orderbok och skuldsättning) före kvällsorder.")
    return reasons[:3]


def main():
    watchlist = json.loads(WATCHLIST_FILE.read_text(encoding="utf-8"))
    ins_df = fetch_fi_insiders(30)
    short_data = fetch_fi_shorting()
    mar_feed = fetch_mfn_mar()
    benchmark = fetch_benchmark()
    companies = []

    for item in watchlist:
        try:
            tk = yf.Ticker(item["ticker"])
            info = tk.info or {}
            hist = tk.history(period="6mo")
            if hist is None or hist.empty:
                print(f"[SKIP] {item['ticker']}: ingen kurshistorik")
                continue

            closes = hist["Close"].dropna()
            price = float(closes.iloc[-1])
            prev_1d = float(closes.iloc[-2]) if len(closes) >= 2 else price
            prev_1m = float(closes.iloc[-22]) if len(closes) >= 22 else float(closes.iloc[0])
            prev_3m = float(closes.iloc[-65]) if len(closes) >= 65 else float(closes.iloc[0])

            change_1d = round(((price - prev_1d) / prev_1d) * 100.0, 1) if prev_1d > 0 else 0.0
            change_1m = round(((price - prev_1m) / prev_1m) * 100.0, 1) if prev_1m > 0 else 0.0
            change_3m = round(((price - prev_3m) / prev_3m) * 100.0, 1) if prev_3m > 0 else 0.0

            recent_20 = hist.tail(20)
            avg_vol_msek = float((recent_20["Close"] * recent_20["Volume"]).mean()) / 1e6

            step = max(1, len(closes) // 42)
            sampled = closes.iloc[::step]
            if sampled.index[-1] != closes.index[-1]:
                sampled = pd.concat([sampled, closes.iloc[[-1]]])
            price_history = [{"d": idx.strftime("%Y-%m-%d"), "c": round(float(v), 2)} for idx, v in sampled.items()]

            ocf = float(info.get("operatingCashflow") or 0)
            ebitda = float(info.get("ebitda") or 0)
            fcf = float(info.get("freeCashflow") or 0)
            shares = float(info.get("sharesOutstanding") or 0)
            pe_ratio = info.get("trailingPE")
            pe_ratio = round(float(pe_ratio), 1) if pe_ratio and math.isfinite(float(pe_ratio)) and 0 < float(pe_ratio) < 250 else None
            mcap_msek = round(float(info.get("marketCap") or 0) / 1e6)

            fcf_ps = (fcf / shares) if (shares > 0 and fcf > 0) else 0.0
            ocf_ratio = round((ocf / ebitda) * 100.0, 1) if (ebitda > 0 and ocf != 0) else 0.0
            raw_g = info.get("revenueGrowth")
            hist_g = round(float(raw_g) * 100.0, 1) if (raw_g is not None and math.isfinite(float(raw_g))) else 7.5
            hist_g = max(-10.0, min(30.0, hist_g))

            dilution_pct = calc_dilution_pct(tk)

            fi_k = item["fi_name"].lower()
            cur_s = next((v for k, v in short_data["current"].items() if fi_k in k), 0.0)
            old_s = next((v for k, v in short_data["old"].items() if fi_k in k), cur_s)
            s_diff = round(cur_s - old_s, 2)

            insider_trades, net_insider_sek, insider_buyers, c_suite_buy = extract_company_insiders(ins_df, item["fi_name"])

            mar_hits = [e for e in mar_feed if fi_k in e["title"].lower()][:5]
            mar_text_all = " ".join(e["title"].lower() for e in mar_hits)
            mar_veto = any(w in mar_text_all for w in (
                "cfo lämnar", "omedelbar verkan", "revisor avgår", "riktad nyemission", "vinstvarning"
            )) and ("omvänd vinstvarning" not in mar_text_all)
            mar_positive = any(w in mar_text_all for w in ("omvänd vinstvarning", "återköp", "ramavtal", "stororder"))
            flagging_hits = [e["title"] for e in mar_hits if "flagg" in e["title"].lower()]

            is_inv = bool(item.get("investmentCompany"))
            veto_ocf = True if is_inv else (ocf > 0 and (ocf_ratio >= 65.0 or ebitda <= 0))
            veto_dil = True if (dilution_pct is None) else (dilution_pct <= 4.0)
            veto_short = s_diff <= 0.75
            veto_liq = price > 0 and avg_vol_msek >= 1.5
            veto_ok = veto_ocf and veto_dil and veto_short and (not mar_veto) and veto_liq

            implied = calc_implied_growth(price, fcf_ps)

            # Kalibrerad 0–100 poängsättning
            score = 54
            if is_inv:
                score += 12
            elif ocf_ratio >= 95:
                score += 16
            elif veto_ocf:
                score += 10
            else:
                score -= 22

            if cur_s == 0:
                score += 8
            elif s_diff < 0:
                score += 10
            elif s_diff > 0.5:
                score -= 14

            if insider_buyers >= 2 and net_insider_sek > 0:
                score += 14
            elif insider_buyers == 1 and net_insider_sek > 0:
                score += 7
            elif net_insider_sek < -500000:
                score -= 6
            if c_suite_buy:
                score += 4

            if dilution_pct is not None:
                if dilution_pct < -0.2:
                    score += 6
                elif dilution_pct > 4.0:
                    score -= 12

            if implied is not None:
                if implied < hist_g - 1.5:
                    score += 10
                elif implied < hist_g + 1.5:
                    score += 4
                elif implied > hist_g + 6:
                    score -= 5

            if mar_positive:
                score += 5
            if mar_veto:
                score -= 25

            score = max(15, min(96, int(score)))
            if not veto_ok:
                score = min(score, 44)

            ai = maybe_gemini({
                "name": item["name"],
                "sector": item.get("sector", ""),
                "price": round(price, 2),
                "change1m": change_1m,
                "ocf_ratio": ocf_ratio,
                "short": cur_s,
                "short_diff": s_diff,
                "insider_buyers_30d": insider_buyers,
                "net_insider_sek": net_insider_sek,
                "implied_fcf_growth": implied,
                "hist_growth": hist_g,
                "veto_ok": veto_ok,
            })

            ai_summary = ai.get("aiSummary") or build_deterministic_summary(
                item, ocf_ratio, cur_s, s_diff, insider_buyers, net_insider_sek, veto_ok, implied, hist_g
            )
            bear_case = ai.get("bearCase") if isinstance(ai.get("bearCase"), list) and len(ai.get("bearCase")) >= 2 else build_deterministic_bear(
                item, implied, hist_g, cur_s, pe_ratio, dilution_pct
            )

            insider_status = "green" if (insider_buyers > 0 and net_insider_sek > 0) else ("red" if net_insider_sek < -500000 else "yellow")
            if insider_buyers > 0 and net_insider_sek > 0:
                insider_val = f"{insider_buyers} köpare ({net_insider_sek / 1e6:+.2f} MSEK)"
            elif net_insider_sek < 0:
                insider_val = f"Nettosälj ({net_insider_sek / 1e6:.2f} MSEK)"
            else:
                insider_val = "Inga affärer (30d)"

            dil_text = f"Aktieantal 12m: {dilution_pct:+.1f} %" if dilution_pct is not None else "Aktieantal stabilt"
            dil_sig_status = "green" if (dilution_pct is not None and dilution_pct <= 0.1) else ("red" if not veto_dil else "yellow")

            companies.append({
                "id": item["id"],
                "name": item["name"],
                "ticker": item["ticker"],
                "sector": item.get("sector", ""),
                "currentPrice": round(price, 2),
                "change1d": change_1d,
                "change1m": change_1m,
                "change3m": change_3m,
                "shortPct": round(cur_s, 2),
                "shortDiff": s_diff,
                "ocfRatio": ocf_ratio,
                "peRatio": pe_ratio,
                "marketCapMsek": mcap_msek,
                "buyScore": score,
                "action": "KÖP" if (veto_ok and score >= 65) else ("UNDVIK" if not veto_ok else "BEHÅLL"),
                "vetoOk": veto_ok,
                "aiSummary": ai_summary,
                "fcfPerShare": round(fcf_ps, 2),
                "histGrowth": hist_g,
                "priceHistory": price_history,
                "veto": {
                    "ocf": {"ok": veto_ocf, "text": "Investmentbolag (OK)" if is_inv else f"OCF/EBITDA {ocf_ratio:.0f} %"},
                    "dilution": {"ok": veto_dil, "text": dil_text + ("" if veto_dil else " (VETO)")},
                    "shorting": {"ok": veto_short, "text": f"Blankning 30d: {s_diff:+.2f} pp" + ("" if veto_short else " (VETO)")},
                    "mar": {"ok": not mar_veto, "text": (mar_hits[0]["title"][:48] if mar_hits else "Inga kritiska MAR")},
                    "liquidity": {"ok": veto_liq, "text": f"Dagsomsättning {avg_vol_msek:.1f} MSEK"},
                },
                "signals": {
                    "insider": {"status": insider_status, "label": "1. FI Insynskluster", "value": insider_val},
                    "short": {"status": "green" if s_diff <= 0 else ("red" if s_diff > 0.5 else "yellow"), "label": "2. FI Blankning 30d", "value": f"{cur_s:.2f} % ({s_diff:+.2f} pp)"},
                    "flagging": {"status": "yellow", "label": "3. Flaggningar", "value": flagging_hits[0][:42] if flagging_hits else "Inga nya i MFN-flödet"},
                    "buyback": {"status": dil_sig_status, "label": "4. Återköp & Utspädning", "value": dil_text},
                    "cashflow": {"status": "green" if veto_ocf else "red", "label": "5. Kassaflöde / ESEF", "value": "Substansvärde / Utdelning" if is_inv else f"OCF/EBITDA {ocf_ratio:.0f} %"},
                    "mar": {"status": "red" if mar_veto else ("green" if mar_positive else "yellow"), "label": "6. MAR-händelser", "value": mar_hits[0]["title"][:42] if mar_hits else "Neutralt flöde"},
                },
                "rhetoricDiff": (
                    f"Senaste MFN-rubrik: \"{mar_hits[0]['title']}\""
                    if mar_hits
                    else "Lägg till GEMINI_API_KEY under GitHub Secrets för automatisk AI-förstärkning av analyserna."
                ),
                "redFlags": (
                    [{"severity": "Hög", "title": "Spärrfilter utlöst", "note": "Minst ett av de fem spärrfiltren misslyckades. Granska kassaflöde, utspädning och blankning noga.", "source": "Aktieradar Veto", "quote": ""}]
                    if not veto_ok else []
                ),
                "bearCase": bear_case,
                "insiderTrades": insider_trades,
                "marEvents": mar_hits,
            })
            print(f"[OK] {item['ticker']}: {price:.2f} kr | score {score} | veto={veto_ok} | short={cur_s:.2f}% | insiders={len(insider_trades)}")
        except Exception as exc:
            print(f"[ERR] {item['ticker']}: {exc}")

    if not companies:
        raise RuntimeError("Inga bolag kunde hämtas — avbryter utan att skriva över dashboard_data.json.")

    payload = {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "live",
        "benchmark": benchmark,
        "holdings": [],
        "companies": companies,
        "outcomeLog": [],
    }
    tmp = OUTPUT_FILE.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(OUTPUT_FILE)
    print(f"[DONE] Skrev {len(companies)} bolag till {OUTPUT_FILE.name}")


if __name__ == "__main__":
    main()
