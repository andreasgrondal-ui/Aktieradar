# Aktieradar

Nordisk aktiebevakning och beslutsstöd i ultra-ren design — med **0-kronors automatisk datamotor** via GitHub Actions och GitHub Pages.

**Live-app:** https://andreasgrondal-ui.github.io/Aktieradar/

## Funktioner
- **Översikt:** Portföljsummering, Mina innehav med 30-dagars trendgraf och tydliga `BEHÅLL` / `SÄLJ`-signaler samt Topp 3 veto-godkända köpkandidater.
- **Alla bolag (Screener):** Sök, filtrera (Köpbara, Innehav, Insynsköp, Veto Stop) och sortera bevakningslistan.
- **Beslutsunderlag (Slide-over):** Interaktiv 6-månaders kursgraf med GAV-linje, kvällsorder-kalkylator, 5-stegs spärrfilter (Veto), 6-delat signalunderlag, tvingande Bear Case, interaktiv Reverse DCF-kalkylator, FI-insynshandel, MFN MAR-nyheter och egna anteckningar.
- **Utfallslogg & Alfa:** Automatisk OMXS30-jämförelse, alfa-graf och CSV-export.
- **PWA & Mörkt/Ljust läge:** Installera direkt på hemskärmen i mobilen. Export/import av säkerhetskopia mellan enheter.

## Automatisk datamotor (0 kr)
GitHub Actions-flödet `.github/workflows/update.yml` kör `update_data.py` varje vardag kl. 18:30 UTC (samt manuellt under fliken **Actions**) och uppdaterar `dashboard_data.json` med data från:
- **Finansinspektionen (FI):** Insynshandel (senaste 30 dagarna) & Blankningsregistret (med 30-dagarstrend via `short_snapshots.json`)
- **MFN RSS:** MAR-händelser och flaggningar
- **Yahoo Finance:** Kurshistorik, kassaflöde (OCF/EBITDA & FCF), utspädning, dagsomsättning och OMXS30 benchmark

### Anpassa bevakningslistan
Redigera [`watchlist.json`](watchlist.json) direkt på GitHub för att lägga till eller ta bort bolag.

### Valfri AI-förstärkning (Gemini)
Lägg till `GEMINI_API_KEY` under **Settings → Secrets and variables → Actions** för att automatiskt få Gemini-genererade sammanfattningar och skräddarsydda Bear Cases vid varje uppdatering.
