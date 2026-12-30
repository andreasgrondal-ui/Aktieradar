/* ============================================================================
   DEMODATA — Fallback när dashboard_data.json inte är tillgänglig
   ============================================================================ */
(function (global) {
  function genSeries(start, end, points, seed) {
    const out = [];
    const now = new Date("2026-12-29T17:30:00Z");
    let s = seed;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
    for (let i = 0; i < points; i++) {
      const t = i / (points - 1);
      const base = start + (end - start) * t;
      const wave = Math.sin(i * 0.45 + seed) * (end * 0.018) + (rand() - 0.5) * (end * 0.016);
      const val = i === points - 1 ? end : Math.max(1, base + wave);
      const d = new Date(now.getTime() - (points - 1 - i) * 3 * 86400000);
      out.push({ d: d.toISOString().slice(0, 10), c: Number(val.toFixed(2)) });
    }
    return out;
  }

  global.AKTIERADAR_DEMO_DATA = {
    generatedAt: "2026-12-29T19:30:00Z",
    source: "demo",
    benchmark: {
      name: "OMXS30",
      ticker: "^OMX",
      change1m: 2.8,
      change3m: 6.4,
      history: genSeries(2410, 2615, 36, 99)
    },
    holdings: [
      { companyId: "nmed", buyPrice: 82.00, shares: 200, buyDate: "2026-04-12" },
      { companyId: "nkyl", buyPrice: 104.00, shares: 150, buyDate: "2026-06-03" },
      { companyId: "svmt", buyPrice: 78.20, shares: 250, buyDate: "2025-11-18" }
    ],
    companies: [
      {
        id: "nmed", name: "Nordic MedTech AB", ticker: "NMED.ST", sector: "Hälsovård",
        currentPrice: 93.60, change1d: 0.8, change1m: 5.4, change3m: 14.1,
        shortPct: 0.35, shortDiff: -0.25, ocfRatio: 112, peRatio: 19.4, marketCapMsek: 6840,
        buyScore: 87, action: "BEHÅLL", vetoOk: true,
        aiSummary: "Starkt kassaflöde (OCF/EBIT 112 %) kombinerat med fallande blankning och fortsatta insynsköp från både VD och CFO. Inga spärrfilter har löst ut — behåll positionen.",
        fcfPerShare: 5.40, histGrowth: 13.5,
        priceHistory: genSeries(81.5, 93.6, 36, 11),
        veto: {
          ocf: { ok: true, text: "OCF/EBIT 112 %" },
          dilution: { ok: true, text: "Aktieantal 12m: 0,0 %" },
          shorting: { ok: true, text: "Blankning 30d: -0,25 pp" },
          mar: { ok: true, text: "Inga kritiska MAR-händelser" },
          liquidity: { ok: true, text: "Dagsomsättning 14,2 MSEK" }
        },
        signals: {
          insider: { status: "green", label: "1. FI Insynskluster", value: "VD + CFO köpte +2,57 MSEK (30d)" },
          short: { status: "green", label: "2. FI Blankning 30d", value: "0,35 % (-0,25 pp)" },
          flagging: { status: "green", label: "3. Flaggningar", value: "Nordisk Småbolagsfond > 5 %" },
          buyback: { status: "green", label: "4. Återköp & Utspädning", value: "0,0 % nya aktier (12m)" },
          cashflow: { status: "green", label: "5. Kassaflöde / ESEF", value: "OCF/EBIT 112 % · Stabilt lager" },
          mar: { status: "yellow", label: "6. MAR-händelser", value: "Normal Q3-rapport" }
        },
        rhetoricDiff: "Ledningen bekräftade organisk tillväxt i Benelux utan att ta bort några nyckeltal jämfört med föregående kvartal.",
        redFlags: [
          { severity: "Medel", title: "Kundkoncentration", note: "Två distributörer står för 34 % av omsättningen.", source: "ÅR 2025, s. 54", quote: "Två enskilda distributionspartners svarade under räkenskapsåret för 19 % respektive 15 % av nettoomsättningen." }
        ],
        bearCase: [
          "Beroende av två stora distributörer ger sårbarhet vid avtalsförnyelse.",
          "Strama regionbudgetar kan skjuta upp sjukhusupphandlingar 6–12 månader.",
          "EU MDR-omcertifieringar kan bli dyrare än budgeterat."
        ],
        insiderTrades: [
          { date: "2026-12-21", person: "Sofia Berglund", role: "VD", type: "Förvärv", amountSek: 1650000 },
          { date: "2026-12-18", person: "Johan Holm", role: "CFO", type: "Förvärv", amountSek: 920000 }
        ],
        marEvents: [
          { date: "2026-11-12", title: "Delårsrapport Q3: Organisk tillväxt +11 % i Benelux", url: "" }
        ]
      },
      {
        id: "nkyl", name: "Nordkyla Industri AB", ticker: "NKYL.ST", sector: "Industri",
        currentPrice: 118.50, change1d: 0.4, change1m: 3.9, change3m: 11.2,
        shortPct: 0.15, shortDiff: -0.10, ocfRatio: 104, peRatio: 17.8, marketCapMsek: 5120,
        buyScore: 84, action: "BEHÅLL", vetoOk: true,
        aiSummary: "Serviceaffären växer stabilt (+14 %), skuldsättningen är låg och bolaget återköper egna aktier för makulering. Både VD och CFO köpte aktier i december — behåll.",
        fcfPerShare: 7.40, histGrowth: 11.2,
        priceHistory: genSeries(105.0, 118.5, 36, 22),
        veto: {
          ocf: { ok: true, text: "OCF/EBIT 104 %" },
          dilution: { ok: true, text: "Aktieantal 12m: -0,8 %" },
          shorting: { ok: true, text: "Blankning 30d: -0,10 pp" },
          mar: { ok: true, text: "Nytt 4-årigt serviceavtal" },
          liquidity: { ok: true, text: "Dagsomsättning 9,8 MSEK" }
        },
        signals: {
          insider: { status: "green", label: "1. FI Insynskluster", value: "VD + CFO köpte +3,33 MSEK (30d)" },
          short: { status: "green", label: "2. FI Blankning 30d", value: "0,15 % (-0,10 pp)" },
          flagging: { status: "yellow", label: "3. Flaggningar", value: "Inga nya flaggningar 90d" },
          buyback: { status: "green", label: "4. Återköp & Utspädning", value: "-0,8 % (makulering)" },
          cashflow: { status: "green", label: "5. Kassaflöde / ESEF", value: "OCF/EBIT 104 % · Låg skuld" },
          mar: { status: "green", label: "6. MAR-händelser", value: "Serviceavtal 140 MSEK" }
        },
        rhetoricDiff: "VD höjde tonläget kring eftermarknadsservice (+14 %) och bekräftade oförändrat marginalmål på 15 %.",
        redFlags: [
          { severity: "Låg", title: "Tysk nyförsäljning", note: "Nyinstallationer i Tyskland backade 6 % i Q3.", source: "Q3 2026, s. 7", quote: "Nyinstallationer på den tyska marknaden minskade med 6 procent i kvartalet, medan serviceavtalen växte med 14 procent." }
        ],
        bearCase: [
          "En utdragen tysk industrirecession kan på sikt pressa serviceavtalen.",
          "Snabba teknikskiften kring köldmedier kan tillfälligt pressa marginalerna.",
          "Lägre likviditet ger större kurssvängningar vid fondutflöden."
        ],
        insiderTrades: [
          { date: "2026-12-18", person: "Henrik Lindholm", role: "VD", type: "Förvärv", amountSek: 2150000 },
          { date: "2026-12-15", person: "Karin Sjöberg", role: "CFO", type: "Förvärv", amountSek: 1180000 }
        ],
        marEvents: [
          { date: "2026-12-08", title: "Tecknar 4-årigt serviceavtal värt 140 MSEK", url: "" }
        ]
      },
      {
        id: "svmt", name: "Svea Molntjänster AB", ticker: "SVMT.ST", sector: "Teknik",
        currentPrice: 67.50, change1d: -1.9, change1m: -11.4, change3m: -16.2,
        shortPct: 2.85, shortDiff: 1.30, ocfRatio: 41, peRatio: 31.2, marketCapMsek: 3920,
        buyScore: 26, action: "SÄLJ", vetoOk: false,
        aiSummary: "Flera spärrfilter har löst ut: operativt kassaflöde faller kraftigt trots stigande vinst, aktiveringar sväller och blankningen ökar snabbt. Avveckla innehavet.",
        fcfPerShare: 1.65, histGrowth: 9.0,
        priceHistory: genSeries(82.4, 67.5, 36, 33),
        veto: {
          ocf: { ok: false, text: "OCF/EBIT 41 % (VETO)" },
          dilution: { ok: false, text: "Aktieantal 12m: +6,4 % (VETO)" },
          shorting: { ok: false, text: "Blankning 30d: +1,30 pp (VETO)" },
          mar: { ok: true, text: "Inga avhopp noterade" },
          liquidity: { ok: true, text: "Dagsomsättning 11,4 MSEK" }
        },
        signals: {
          insider: { status: "red", label: "1. FI Insynskluster", value: "Styrelsesälj -1,90 MSEK" },
          short: { status: "red", label: "2. FI Blankning 30d", value: "2,85 % (+1,30 pp)" },
          flagging: { status: "red", label: "3. Flaggningar", value: "Ankarägare flaggade < 10 %" },
          buyback: { status: "red", label: "4. Återköp & Utspädning", value: "+6,4 % fler aktier (12m)" },
          cashflow: { status: "red", label: "5. Kassaflöde / ESEF", value: "OCF/EBIT 41 % · Höga aktiveringar" },
          mar: { status: "yellow", label: "6. MAR-händelser", value: "Borttagen NRR i Q3" }
        },
        rhetoricDiff: "VARNING: Nyckeltalet Net Revenue Retention (NRR) togs bort ur rapporten i Q3 efter tre kvartal av nedgång.",
        redFlags: [
          { severity: "Hög", title: "Kassaflöde vs Vinst", note: "Nettovinst steg 28 % men operativt kassaflöde föll 19 %.", source: "Q3 2026, s. 16", quote: "Kassaflöde från den löpande verksamheten uppgick till 14,2 MSEK (17,5), påverkat av ökade kundfordringar." },
          { severity: "Hög", title: "Aktiverade kostnader", note: "Aktiveringar motsvarar nu 68 % av EBITDA.", source: "Q3 2026, s. 21", quote: "Under niomånadersperioden har utgifter för egenutvecklad mjukvara aktiverats med 39,4 MSEK (22,1)." }
        ],
        bearCase: [
          "Utan aktiverade utvecklingskostnader är rörelseresultatet negativt.",
          "Borttagen NRR-rapportering tyder på dold kundflykt (churn).",
          "Snabbt stigande blankning (+1,30 pp på 30d) bekräftar nedsidesrisken."
        ],
        insiderTrades: [
          { date: "2026-12-06", person: "Mikael Lind", role: "Styrelse", type: "Avyttring", amountSek: -1900000 }
        ],
        marEvents: [
          { date: "2026-11-28", title: "Flaggning: Nordisk Tillväxtkapital understiger 10 %", url: "" }
        ]
      },
      {
        id: "bhyd", name: "Borealis Hydraulik AB", ticker: "BHYD.ST", sector: "Industri",
        currentPrice: 142.00, change1d: 1.4, change1m: 7.2, change3m: 16.8,
        shortPct: 0.20, shortDiff: -0.45, ocfRatio: 118, peRatio: 16.2, marketCapMsek: 9450,
        buyScore: 94, action: "KÖP", vetoOk: true,
        aiSummary: "Starkast konvergens i hela urvalet: tre tunga insynsköp (VD, CFO, styrelse), fallande blankning, aktieåterköp och omvänd vinstvarning. Handlas med tydlig rabatt i Reverse DCF.",
        fcfPerShare: 9.80, histGrowth: 12.6,
        priceHistory: genSeries(121.0, 142.0, 36, 44),
        veto: {
          ocf: { ok: true, text: "OCF/EBIT 118 %" },
          dilution: { ok: true, text: "Aktieantal 12m: -1,4 %" },
          shorting: { ok: true, text: "Blankning 30d: -0,45 pp" },
          mar: { ok: true, text: "Omvänd vinstvarning Q3 (+)" },
          liquidity: { ok: true, text: "Dagsomsättning 18,6 MSEK" }
        },
        signals: {
          insider: { status: "green", label: "1. FI Insynskluster", value: "3 köpare (VD+CFO+Styr) +4,81 MSEK" },
          short: { status: "green", label: "2. FI Blankning 30d", value: "0,20 % (-0,45 pp)" },
          flagging: { status: "green", label: "3. Flaggningar", value: "Industriinvest AB > 5 %" },
          buyback: { status: "green", label: "4. Återköp & Utspädning", value: "-1,4 % (makulering)" },
          cashflow: { status: "green", label: "5. Kassaflöde / ESEF", value: "OCF/EBIT 118 % · Nettoskuld 0,3x" },
          mar: { status: "green", label: "6. MAR-händelser", value: "Omvänd vinstvarning Q3" }
        },
        rhetoricDiff: "VD lyfte fram rekordhög orderbok inom gruv- och marinsegmentet samt +120 bps i bruttomarginal.",
        redFlags: [],
        bearCase: [
          "35 % av omsättningen går till gruvsektorn som är cyklisk.",
          "En kraftigt stärkt krona kan dämpa exportmarginalerna.",
          "Ny produktionslina kräver 65 MSEK i investeringar under 2027."
        ],
        insiderTrades: [
          { date: "2026-12-22", person: "Oskar Sandberg", role: "VD", type: "Förvärv", amountSek: 2400000 },
          { date: "2026-12-20", person: "Linda Åkerman", role: "CFO", type: "Förvärv", amountSek: 1350000 },
          { date: "2026-12-17", person: "Bengt Olsson", role: "Styrelse", type: "Förvärv", amountSek: 1060000 }
        ],
        marEvents: [
          { date: "2026-12-14", title: "Omvänd vinstvarning: Rörelseresultatet överträffar förväntningarna", url: "" }
        ]
      },
      {
        id: "fgeo", name: "FjordGeo Sensorer ASA", ticker: "FGEO.OL", sector: "Försvar & Tech",
        currentPrice: 64.50, change1d: 0.9, change1m: 4.1, change3m: 9.6,
        shortPct: 0.00, shortDiff: 0.00, ocfRatio: 109, peRatio: 18.1, marketCapMsek: 4380,
        buyScore: 86, action: "KÖP", vetoOk: true,
        aiSummary: "Lönsam sensortillverkare med nettokassa, noll blankning och nytt flerårigt försvarsavtal. VD och styrelse köpte aktier efter en tillfällig leveransförskjutning i Q3.",
        fcfPerShare: 4.10, histGrowth: 14.2,
        priceHistory: genSeries(58.5, 64.5, 36, 55),
        veto: {
          ocf: { ok: true, text: "OCF/EBIT 109 %" },
          dilution: { ok: true, text: "Aktieantal 12m: 0,0 %" },
          shorting: { ok: true, text: "Blankning 30d: 0,00 pp" },
          mar: { ok: true, text: "Ramavtal 210 MNOK (+)" },
          liquidity: { ok: true, text: "Dagsomsättning 12,1 MSEK" }
        },
        signals: {
          insider: { status: "green", label: "1. FI Insynskluster", value: "VD + Styr köpte +3,07 MSEK" },
          short: { status: "green", label: "2. FI Blankning 30d", value: "0,00 % (oförändrad)" },
          flagging: { status: "green", label: "3. Flaggningar", value: "Oslo Aktiv Fond > 5 %" },
          buyback: { status: "yellow", label: "4. Återköp & Utspädning", value: "0,0 % förändring" },
          cashflow: { status: "green", label: "5. Kassaflöde / ESEF", value: "OCF/EBIT 109 % · Nettokassa" },
          mar: { status: "green", label: "6. MAR-händelser", value: "Ramavtal kabelövervakning" }
        },
        rhetoricDiff: "Ökat fokus på 3–5-åriga service- och övervakningskontrakt som jämnar ut intäkterna.",
        redFlags: [
          { severity: "Låg", title: "Slagiga kvartal", note: "Större projektleveranser flyttades från Q3 till Q4.", source: "Q3 2026, s. 9", quote: "Leveranstidpunkter för två större marina projekt flyttades från Q3 till Q4." }
        ],
        bearCase: [
          "Förskjutna projektleveranser kan ge tillfälliga vinstmissar enskilda kvartal.",
          "Offentliga försvars- och havsbudgetar kan fördröjas politiskt.",
          "Långa ledtider på specialoptik från enskild underleverantör."
        ],
        insiderTrades: [
          { date: "2026-12-19", person: "Espen Solberg", role: "VD", type: "Förvärv", amountSek: 1950000 },
          { date: "2026-12-16", person: "Ingrid Haugen", role: "Styrelse", type: "Förvärv", amountSek: 1120000 }
        ],
        marEvents: [
          { date: "2026-12-11", title: "Tilldelas ramavtal på 210 MNOK för marin kabelövervakning", url: "" }
        ]
      },
      {
        id: "kvet", name: "KronoVet Diagnostik AB", ticker: "KVET.ST", sector: "Hälsovård",
        currentPrice: 92.00, change1d: 0.2, change1m: 2.6, change3m: 7.5,
        shortPct: 0.10, shortDiff: -0.15, ocfRatio: 106, peRatio: 20.5, marketCapMsek: 3610,
        buyScore: 80, action: "KÖP", vetoOk: true,
        aiSummary: "Konjunkturokänslig veterinärdiagnostik med stark kassaflödeskonvertering och färska köp från CFO och styrelse. Prishöjningar har gått igenom utan volymtapp.",
        fcfPerShare: 5.55, histGrowth: 11.4,
        priceHistory: genSeries(85.2, 92.0, 36, 66),
        veto: {
          ocf: { ok: true, text: "OCF/EBIT 106 %" },
          dilution: { ok: true, text: "Aktieantal 12m: -0,4 %" },
          shorting: { ok: true, text: "Blankning 30d: -0,15 pp" },
          mar: { ok: true, text: "Inga kritiska MAR-händelser" },
          liquidity: { ok: true, text: "Dagsomsättning 8,4 MSEK" }
        },
        signals: {
          insider: { status: "green", label: "1. FI Insynskluster", value: "CFO + Styr köpte +2,24 MSEK" },
          short: { status: "green", label: "2. FI Blankning 30d", value: "0,10 % (-0,15 pp)" },
          flagging: { status: "yellow", label: "3. Flaggningar", value: "Inga nya flaggningar" },
          buyback: { status: "green", label: "4. Återköp & Utspädning", value: "-0,4 % (återköp)" },
          cashflow: { status: "green", label: "5. Kassaflöde / ESEF", value: "OCF/EBIT 106 % · Låg skuld" },
          mar: { status: "yellow", label: "6. MAR-händelser", value: "Stabil Q3-rapport" }
        },
        rhetoricDiff: "Stabilt språkbruk; ledningen bekräftar att prishöjningar på 4 % gått igenom utan volymtapp.",
        redFlags: [],
        bearCase: [
          "Konsolidering bland europeiska veterinärkedjor ger köparna prispress.",
          "Mindre tilläggsförvärv i Danmark ska integreras under 2027.",
          "Husdjurstrenden i Sverige har normaliserats."
        ],
        insiderTrades: [
          { date: "2026-12-23", person: "Maria Ek", role: "CFO", type: "Förvärv", amountSek: 1280000 },
          { date: "2026-12-18", person: "Jonas Ström", role: "Styrelse", type: "Förvärv", amountSek: 960000 }
        ],
        marEvents: []
      },
      {
        id: "meln", name: "Mälaren Elnätsteknik AB", ticker: "MELN.ST", sector: "Energi & Nät",
        currentPrice: 168.00, change1d: 0.5, change1m: 1.9, change3m: 6.1,
        shortPct: 0.00, shortDiff: 0.00, ocfRatio: 98, peRatio: 21.8, marketCapMsek: 7900,
        buyScore: 76, action: "KÖP", vetoOk: true,
        aiSummary: "Långsiktig vinnare på nordisk elnätsmodernisering med fleråriga ramavtal och tydligt VD-köp. Något högre värdering placerar bolaget strax utanför Topp 3 just nu.",
        fcfPerShare: 9.60, histGrowth: 10.2,
        priceHistory: genSeries(158.0, 168.0, 36, 77),
        veto: {
          ocf: { ok: true, text: "OCF/EBIT 98 %" },
          dilution: { ok: true, text: "Aktieantal 12m: 0,0 %" },
          shorting: { ok: true, text: "Blankning 30d: 0,00 pp" },
          mar: { ok: true, text: "Ramavtal Svenska kraftnät (+)" },
          liquidity: { ok: true, text: "Dagsomsättning 15,0 MSEK" }
        },
        signals: {
          insider: { status: "green", label: "1. FI Insynskluster", value: "VD köpte +1,45 MSEK" },
          short: { status: "green", label: "2. FI Blankning 30d", value: "0,00 % (oförändrad)" },
          flagging: { status: "yellow", label: "3. Flaggningar", value: "Inga nya flaggningar" },
          buyback: { status: "yellow", label: "4. Återköp & Utspädning", value: "0,0 % förändring" },
          cashflow: { status: "green", label: "5. Kassaflöde / ESEF", value: "OCF/EBIT 98 % · Låg skuld" },
          mar: { status: "green", label: "6. MAR-händelser", value: "Flerårigt elnätsavtal" }
        },
        rhetoricDiff: "Betonar fleråriga ramavtal med svenska och finska nätägare.",
        redFlags: [],
        bearCase: [
          "Koppar- och stålpristoppar kan pressa marginalen på fastprisavtal.",
          "Brist på erfarna elingenjörer kan begränsa tillväxttakten.",
          "Förändringar i reglerade intäktsramar kan påverka investeringstakten."
        ],
        insiderTrades: [
          { date: "2026-12-17", person: "Patrik Lund", role: "VD", type: "Förvärv", amountSek: 1450000 }
        ],
        marEvents: []
      },
      {
        id: "abio", name: "Aros Bioprocess AB", ticker: "ABIO.ST", sector: "Miljöteknik",
        currentPrice: 54.00, change1d: -0.3, change1m: 1.4, change3m: 4.5,
        shortPct: 0.05, shortDiff: -0.05, ocfRatio: 94, peRatio: 18.6, marketCapMsek: 2140,
        buyScore: 71, action: "KÖP", vetoOk: true,
        aiSummary: "Lönsam vattenrening med återkommande filterbyten och två styrelseköp i december. Kliver in i Topp 3 så fort något av toppvalen flyttas till dina innehav.",
        fcfPerShare: 3.05, histGrowth: 9.5,
        priceHistory: genSeries(51.5, 54.0, 36, 88),
        veto: {
          ocf: { ok: true, text: "OCF/EBIT 94 %" },
          dilution: { ok: true, text: "Aktieantal 12m: 0,0 %" },
          shorting: { ok: true, text: "Blankning 30d: -0,05 pp" },
          mar: { ok: true, text: "Inga kritiska MAR-händelser" },
          liquidity: { ok: true, text: "Dagsomsättning 5,2 MSEK" }
        },
        signals: {
          insider: { status: "yellow", label: "1. FI Insynskluster", value: "2 styrelseköp +1,10 MSEK" },
          short: { status: "green", label: "2. FI Blankning 30d", value: "0,05 % (-0,05 pp)" },
          flagging: { status: "yellow", label: "3. Flaggningar", value: "Inga nya flaggningar" },
          buyback: { status: "yellow", label: "4. Återköp & Utspädning", value: "0,0 % förändring" },
          cashflow: { status: "green", label: "5. Kassaflöde / ESEF", value: "OCF/EBIT 94 % · Låg skuld" },
          mar: { status: "yellow", label: "6. MAR-händelser", value: "Neutralt flöde" }
        },
        rhetoricDiff: "Tydligare fokus på kassaflöde och minskad rörelsekapitalbindning.",
        redFlags: [],
        bearCase: [
          "Långa kommunala säljcykler på 12–18 månader.",
          "Varken VD eller CFO deltog i decemberköpen.",
          "Större tyska konkurrenter kan pressa priser i upphandlingar."
        ],
        insiderTrades: [
          { date: "2026-12-16", person: "Nils Borg", role: "Styrelse", type: "Förvärv", amountSek: 820000 }
        ],
        marEvents: []
      },
      {
        id: "skls", name: "Skandia Logistiksystem AB", ticker: "SKLS.ST", sector: "Industri",
        currentPrice: 152.00, change1d: -1.1, change1m: -6.8, change3m: -10.5,
        shortPct: 3.40, shortDiff: 1.15, ocfRatio: 82, peRatio: 15.9, marketCapMsek: 8100,
        buyScore: 44, action: "UNDVIK", vetoOk: false,
        aiSummary: "Blockerad av spärrfilter: blankningen har ökat kraftigt (+1,15 pp på 30 dagar) samtidigt som varulagret sväller snabbare än omsättningen. Klassisk värdefälla.",
        fcfPerShare: 7.10, histGrowth: 8.4,
        priceHistory: genSeries(170.0, 152.0, 36, 101),
        veto: {
          ocf: { ok: true, text: "OCF/EBIT 82 %" },
          dilution: { ok: true, text: "Aktieantal 12m: +0,5 %" },
          shorting: { ok: false, text: "Blankning 30d: +1,15 pp (VETO)" },
          mar: { ok: true, text: "Inga avhopp" },
          liquidity: { ok: true, text: "Dagsomsättning 19,2 MSEK" }
        },
        signals: {
          insider: { status: "yellow", label: "1. FI Insynskluster", value: "1 styrelseköp (+0,54 MSEK)" },
          short: { status: "red", label: "2. FI Blankning 30d", value: "3,40 % (+1,15 pp)" },
          flagging: { status: "red", label: "3. Flaggningar", value: "Fond flaggade < 5 %" },
          buyback: { status: "yellow", label: "4. Återköp & Utspädning", value: "+0,5 % (optioner)" },
          cashflow: { status: "yellow", label: "5. Kassaflöde / ESEF", value: "Lager +22 % mot +5 % oms." },
          mar: { status: "yellow", label: "6. MAR-händelser", value: "Nedtonat marginalmål" }
        },
        rhetoricDiff: "I Q2 betonade VD 'EBIT-marginaler över 14 %'. I Q3 ersattes detta av 'långsiktig volymtillväxt'.",
        redFlags: [
          { severity: "Medel", title: "Växande varulager", note: "Lagret ökade 22 % medan omsättningen steg 5 %.", source: "Q3 2026, s. 14", quote: "Varulager uppgick per den 30 september till 318 MSEK (261), drivet av säkerhetslager." }
        ],
        bearCase: [
          "Blankare har ökat kraftigt (+1,15 pp på 30 dagar) inför Q4.",
          "Risk för framtida lagernedskrivningar vid prispress.",
          "Varken VD eller CFO köper aktier efter kursfallet."
        ],
        insiderTrades: [
          { date: "2026-12-10", person: "Eva-Lena Forsberg", role: "Styrelse", type: "Förvärv", amountSek: 540000 }
        ],
        marEvents: []
      },
      {
        id: "krel", name: "KronoEl Infrastruktur AB", ticker: "KREL.ST", sector: "Energi & Nät",
        currentPrice: 48.20, change1d: -2.4, change1m: -14.0, change3m: -19.2,
        shortPct: 0.75, shortDiff: 0.20, ocfRatio: 86, peRatio: 14.2, marketCapMsek: 1960,
        buyScore: 31, action: "UNDVIK", vetoOk: false,
        aiSummary: "Blockerad av spärrfilter: bolagets CFO avgick med omedelbar verkan 19 december via MAR-meddelande. Avvakta tills ny finanschef och bokslut ligger på bordet.",
        fcfPerShare: 2.30, histGrowth: 8.8,
        priceHistory: genSeries(59.6, 48.2, 36, 112),
        veto: {
          ocf: { ok: true, text: "OCF/EBIT 86 %" },
          dilution: { ok: true, text: "Aktieantal 12m: +1,0 %" },
          shorting: { ok: true, text: "Blankning 30d: +0,20 pp" },
          mar: { ok: false, text: "CFO avgår omedelbart (VETO)" },
          liquidity: { ok: true, text: "Dagsomsättning 6,3 MSEK" }
        },
        signals: {
          insider: { status: "yellow", label: "1. FI Insynskluster", value: "VD köpte före avhoppet" },
          short: { status: "yellow", label: "2. FI Blankning 30d", value: "0,75 % (+0,20 pp)" },
          flagging: { status: "yellow", label: "3. Flaggningar", value: "Inga nya flaggningar" },
          buyback: { status: "yellow", label: "4. Återköp & Utspädning", value: "+1,0 % (12m)" },
          cashflow: { status: "yellow", label: "5. Kassaflöde / ESEF", value: "OCF/EBIT 86 % · Skuld 2,1x" },
          mar: { status: "red", label: "6. MAR-händelser", value: "CFO avgår med omedelbar verkan" }
        },
        rhetoricDiff: "Plötsligt byte på finanschefsposten utan tydlig efterträdare eller förklaring.",
        redFlags: [
          { severity: "Hög", title: "Oväntat CFO-avhopp", note: "Finanschefen lämnar omedelbart inför bokslutet.", source: "MAR 2026-12-19", quote: "Bolagets CFO lämnar sitt uppdrag med omedelbar verkan på egen begäran." }
        ],
        bearCase: [
          "Plötsligt CFO-avhopp inför årsbokslut är en stark varningssignal.",
          "Ökad risk för nedskrivningar av projektfordringar i Q4.",
          "Avvakta tills reviderad årsredovisning publicerats."
        ],
        insiderTrades: [
          { date: "2026-12-04", person: "Lars Holm", role: "VD", type: "Förvärv", amountSek: 600000 }
        ],
        marEvents: [
          { date: "2026-12-19", title: "MAR: CFO lämnar bolaget med omedelbar verkan", url: "" }
        ]
      }
    ],
    outcomeLog: [
      { id: "log-1", date: "2026-04-12", companyId: "nmed", company: "Nordic MedTech AB", status: "Öppen", entryPrice: 82.00, currentPrice: 93.60, omxsgiReturn: 6.8 },
      { id: "log-2", date: "2026-06-03", companyId: "nkyl", company: "Nordkyla Industri AB", status: "Öppen", entryPrice: 104.00, currentPrice: 118.50, omxsgiReturn: 5.4 },
      { id: "log-3", date: "2025-11-18", companyId: "svmt", company: "Svea Molntjänster AB", status: "Öppen", entryPrice: 78.20, currentPrice: 67.50, omxsgiReturn: 11.2 },
      { id: "log-4", date: "2025-05-10", companyId: "dalv", company: "Dalarnas Verkstad AB", status: "Stängd", entryPrice: 132.00, currentPrice: 179.50, omxsgiReturn: 14.5 }
    ]
  };
})(window);
