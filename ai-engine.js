/**
 * EcoPulse AI — Carbon Emission Model, Non-Overlapping Action Planner & Lightweight NLP Advisor
 * Aligned with UN SDG 13 (Climate Action), Target 13.3
 * Boundary: Individual urban lifestyle footprint (26 active commute days/month; 30 days/month residential cooling).
 */

// Operational tailpipe (WRI India 2015 petrol factor 2.27193 kg CO2/L) & CEA v22.0 EV grid factor
const PETROL_KG_CO2_PER_LITRE = 2.27193;
const GRID_KG_PER_KWH = 0.675; // CEA Version 22.0 weighted grid factor FY 2025-26 (CO2 only, excl. upstream/T&D)
const EV_KWH_PER_KM = 0.14;    // Compact EV operational draw (~14 kWh/100 km, excl. charging losses/battery LCA)

const TRANSPORT_FACTORS = {
  petrol_car: { label: "Petrol Car / Solo SUV", kgPerKm: 0.192, costPerKm: 8.5, assumption: "Mid-size petrol car (~11.8 km/L, 2.27193 kg CO2/L, single occupant, excl. upstream)" },
  diesel_car: { label: "Diesel Car", kgPerKm: 0.171, costPerKm: 7.2, assumption: "Mid-size diesel car (~15.5 km/L, single occupant, excl. upstream)" },
  motorbike: { label: "Petrol Two-Wheeler", kgPerKm: Number((PETROL_KG_CO2_PER_LITRE / 45).toFixed(4)), costPerKm: 3.1, assumption: "110-150cc motorcycle (~45 km/L, 2.27193 kg CO2/L operational, single occupant)" },
  ev: { label: "Electric Vehicle (EV)", kgPerKm: Number((EV_KWH_PER_KM * GRID_KG_PER_KWH).toFixed(4)), costPerKm: 1.4, assumption: "Compact EV (0.14 kWh/km x 0.675 kg CO2/kWh CEA v22.0 operational, excl. battery/T&D)" },
  public_transit: { label: "Metro / Electric Bus", kgPerKm: 0.032, costPerKm: 1.8, assumption: "High-occupancy urban metro/bus per passenger-km" },
  walk_cycle: { label: "Walking / Cycling", kgPerKm: 0.0, costPerKm: 0.0, assumption: "Zero operational tailpipe or grid electricity emissions" }
};

const DIET_MONTHLY_KG = {
  meat_heavy: { label: "High-Meat Diet", kg: 145 },
  balanced: { label: "Balanced / Occasional Meat", kg: 95 },
  vegetarian: { label: "Vegetarian", kg: 62 },
  vegan: { label: "Plant-Based / Vegan", kg: 44 }
};

const DEFAULT_GRID_TARIFF_RS_PER_KWH = 7.5;
const AC_DEFAULT_KW = 1.2;
const BLDC_FAN_KW = 0.035; // 35W BLDC ceiling fan running alongside 25C AC hybrid cooling
const COMMUTE_DAYS_PER_MONTH = 26;
const COOLING_DAYS_PER_MONTH = 30;
// Illustrative modeled baseline waste emissions (CO2e/month), NOT physical waste mass.
const BASE_WASTE_EMISSIONS_KG_CO2E_PER_MONTH = 36;
// Stand.earth / Clean Mobility Collective (2022) cites ~0.285 kg CO2 India last-mile (uncertain) vs 0.204 kg global;
// EcoPulse uses 0.65 kg CO2e/parcel as a documented project assumption combining last-mile (~0.285 kg) + packaging/reverse-logistics (~0.365 kg).
const PARCEL_KG_PER_ITEM = 0.65;
// Illustrative project benchmark (~2.16 t/yr); not an official UN or Paris Agreement personal cap.
const ECOPULSE_MONTHLY_BENCHMARK_KG = 180;

function clampNumber(val, min, max, fallback = 0) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function sanitizeProfile(raw = {}) {
  return {
    transport: TRANSPORT_FACTORS[raw.transport] ? raw.transport : "petrol_car",
    km: clampNumber(raw.km, 0, 300, 0),
    kwh: clampNumber(raw.kwh, 0, 3000, 0), // Monthly non-AC electricity (excl. AC)
    solarPct: clampNumber(raw.solarPct, 0, 100, 0),
    diet: DIET_MONTHLY_KG[raw.diet] ? raw.diet : "balanced",
    wastePct: clampNumber(raw.wastePct, 0, 100, 0),
    deliveries: clampNumber(raw.deliveries, 0, 100, 0),
    acHours: clampNumber(raw.acHours, 0, 24, 0),
    tariff: raw.tariff != null ? clampNumber(raw.tariff, 0, 30, DEFAULT_GRID_TARIFF_RS_PER_KWH) : DEFAULT_GRID_TARIFF_RS_PER_KWH
  };
}

// EcoPulse-defined 0-100 Sustainability Score:
// 100 at <= 80 kg/mo, 80 at 180 kg/mo benchmark, scales linearly down to 0 at >= 580 kg/mo.
function computeSustainabilityScore(monthlyKg) {
  const safeKg = Math.max(0, Number.isFinite(monthlyKg) ? monthlyKg : 0);
  if (safeKg <= 80) return 100;
  return Math.max(0, Math.min(100, Math.round(100 - (safeKg - 80) * 0.2)));
}

function computeFootprintCore(rawProfile, overrides = {}) {
  const profile = sanitizeProfile(rawProfile);
  const tr = TRANSPORT_FACTORS[profile.transport];
  const diet = DIET_MONTHLY_KG[profile.diet];

  const monthlyKm = profile.km * COMMUTE_DAYS_PER_MONTH;
  const effectiveTransportRate = overrides.effectiveTransportKgPerKm != null
    ? overrides.effectiveTransportKgPerKm
    : tr.kgPerKm;
  const transportKg = monthlyKm * effectiveTransportRate;

  const effectiveAcHours = overrides.acHours != null ? overrides.acHours : profile.acHours;
  const effectiveNonAcKwh = overrides.nonAcKwh != null ? overrides.nonAcKwh : profile.kwh;
  const extraFanKwh = overrides.extraFanKwh != null ? overrides.extraFanKwh : 0;
  const acExtraKwh = effectiveAcHours * AC_DEFAULT_KW * COOLING_DAYS_PER_MONTH;
  const totalKwh = effectiveNonAcKwh + acExtraKwh + extraFanKwh;

  const effectiveSolarPct = clampNumber(
    overrides.solarPct != null ? overrides.solarPct : profile.solarPct,
    0,
    100,
    profile.solarPct
  );
  const gridFraction = Math.max(0, 1 - effectiveSolarPct / 100);
  const energyKg = totalKwh * gridFraction * GRID_KG_PER_KWH;

  const dietReductionKg = overrides.dietReductionKg != null ? overrides.dietReductionKg : 0;
  const dietKg = Math.max(20, diet.kg - dietReductionKg);

  const effectiveWastePct = overrides.wastePct != null ? overrides.wastePct : profile.wastePct;
  const effectiveDeliveries = overrides.deliveries != null ? overrides.deliveries : profile.deliveries;
  const baseWasteKg = BASE_WASTE_EMISSIONS_KG_CO2E_PER_MONTH * (1 - (effectiveWastePct / 100) * 0.65);
  const parcelKg = effectiveDeliveries * PARCEL_KG_PER_ITEM;
  const lifestyleKg = baseWasteKg + parcelKg;

  const totalMonthlyExact = Math.max(0, transportKg + energyKg + dietKg + lifestyleKg);
  const totalMonthly = Math.round(totalMonthlyExact);
  const totalAnnualTonnes = Number(((totalMonthlyExact * 12) / 1000).toFixed(2));

  const score = computeSustainabilityScore(totalMonthlyExact);
  const gap = Math.round(totalMonthlyExact - ECOPULSE_MONTHLY_BENCHMARK_KG);

  const sectors = [
    { id: "transport", name: "Transport & Commute", kg: Math.round(transportKg), exactKg: transportKg, color: "#0f766e" },
    { id: "energy", name: "Home Energy & Cooling", kg: Math.round(energyKg), exactKg: energyKg, color: "#1d6a46" },
    { id: "diet", name: "Diet & Food Supply", kg: Math.round(dietKg), exactKg: dietKg, color: "#10b981" },
    { id: "lifestyle", name: "Waste & Deliveries", kg: Math.round(lifestyleKg), exactKg: lifestyleKg, color: "#65a30d" }
  ];

  const topSector = [...sectors].sort((a, b) => b.exactKg - a.exactKg)[0];

  return {
    profile,
    totalMonthly,
    totalMonthlyExact,
    totalAnnualTonnes,
    score,
    gap,
    sectors,
    topSector,
    transportLabel: tr.label,
    dietLabel: diet.label,
    totalKwh,
    acExtraKwh,
    gridKwh: totalKwh * gridFraction
  };
}

function computeFootprint(profile) {
  return computeFootprintCore(profile);
}

function getActionEffect(profile, actionId) {
  const safe = sanitizeProfile(profile);
  const curTr = TRANSPORT_FACTORS[safe.transport];
  const transit = TRANSPORT_FACTORS.public_transit;
  const extraSolarPct = Math.min(40, Math.max(0, 75 - safe.solarPct));

  switch (actionId) {
    case "shift_transit": {
      if (!["petrol_car", "diesel_car", "motorbike"].includes(safe.transport) || safe.km <= 0) return null;
      const blendedKgPerKm = 0.3 * curTr.kgPerKm + 0.7 * transit.kgPerKm;
      const costSavedRsYr = Math.round(safe.km * COMMUTE_DAYS_PER_MONTH * 12 * Math.max(0, curTr.costPerKm - transit.costPerKm) * 0.7);
      return { effectiveTransportKgPerKm: blendedKgPerKm, extraRsYr: costSavedRsYr };
    }
    case "rooftop_solar": {
      if (extraSolarPct <= 0 || (safe.kwh + safe.acHours * AC_DEFAULT_KW * COOLING_DAYS_PER_MONTH) <= 0) return null;
      const targetSolarPct = Math.min(100, safe.solarPct + extraSolarPct);
      const addedKwhShare = (targetSolarPct - safe.solarPct) / 100;
      const totalKwh = safe.kwh + safe.acHours * AC_DEFAULT_KW * COOLING_DAYS_PER_MONTH;
      return {
        solarPct: targetSolarPct,
        extraSolarPct,
        extraRsYr: Math.round(totalKwh * addedKwhShare * safe.tariff * 12)
      };
    }
    case "smart_cooling": {
      if (safe.acHours <= 0 || safe.solarPct >= 100) return null;
      // 25C thermostat setpoint saves ~30% AC load, offset by 35W BLDC ceiling fan draw over active hours
      const acSavedKwhMo = safe.acHours * AC_DEFAULT_KW * 0.3 * COOLING_DAYS_PER_MONTH;
      const fanAddedKwhMo = safe.acHours * BLDC_FAN_KW * COOLING_DAYS_PER_MONTH;
      const netSavedKwhMo = Math.max(0, acSavedKwhMo - fanAddedKwhMo);
      const gridFraction = Math.max(0, 1 - safe.solarPct / 100);
      return {
        acHours: safe.acHours * 0.7,
        extraFanKwh: fanAddedKwhMo,
        extraRsYr: Math.round(netSavedKwhMo * 12 * gridFraction * safe.tariff)
      };
    }
    case "plant_forward": {
      if (!["meat_heavy", "balanced"].includes(safe.diet)) return null;
      const diffMonthlyKg = safe.diet === "meat_heavy" ? 35 : 23;
      const costRsYr = safe.diet === "meat_heavy" ? 4800 : 3200;
      return { dietReductionKg: diffMonthlyKg, extraRsYr: costRsYr };
    }
    case "waste_compost": {
      if (safe.wastePct >= 85) return null;
      return {
        wastePct: 85,
        extraRsYr: Math.round(((85 - safe.wastePct) / 85) * 1200)
      };
    }
    case "bundle_orders": {
      if (safe.deliveries < 2) return null;
      return {
        deliveries: safe.deliveries * 0.5,
        extraRsYr: Math.round(safe.deliveries * 0.5 * 20 * 12)
      };
    }
    case "led_standby": {
      if (safe.kwh <= 0 || safe.solarPct >= 100) return null;
      const gridFraction = Math.max(0, 1 - safe.solarPct / 100);
      const savedNonAcKwh = safe.kwh * 0.04;
      return {
        nonAcKwh: safe.kwh * 0.96,
        extraRsYr: Math.round(savedNonAcKwh * 12 * gridFraction * safe.tariff)
      };
    }
    default:
      return null;
  }
}

function simulateAdoptedPlan(rawProfile, adoptedIds) {
  const safe = sanitizeProfile(rawProfile);
  const base = computeFootprintCore(safe);
  const idList = Array.from(adoptedIds || []);

  const overrides = {
    effectiveTransportKgPerKm: null,
    solarPct: safe.solarPct,
    acHours: safe.acHours,
    nonAcKwh: safe.kwh,
    extraFanKwh: 0,
    dietReductionKg: 0,
    wastePct: safe.wastePct,
    deliveries: safe.deliveries
  };

  for (const id of idList) {
    const eff = getActionEffect(safe, id);
    if (!eff) continue;
    if (eff.effectiveTransportKgPerKm != null) overrides.effectiveTransportKgPerKm = eff.effectiveTransportKgPerKm;
    if (eff.solarPct != null) overrides.solarPct = Math.max(overrides.solarPct, eff.solarPct);
    if (eff.acHours != null) overrides.acHours = Math.min(overrides.acHours, eff.acHours);
    if (eff.nonAcKwh != null) overrides.nonAcKwh = Math.min(overrides.nonAcKwh, eff.nonAcKwh);
    if (eff.extraFanKwh != null) overrides.extraFanKwh = Math.max(overrides.extraFanKwh, eff.extraFanKwh);
    if (eff.dietReductionKg != null) overrides.dietReductionKg = Math.max(overrides.dietReductionKg, eff.dietReductionKg);
    if (eff.wastePct != null) overrides.wastePct = Math.max(overrides.wastePct, eff.wastePct);
    if (eff.deliveries != null) overrides.deliveries = Math.min(overrides.deliveries, eff.deliveries);
  }

  const simulated = computeFootprintCore(safe, overrides);
  const savedKgYr = Math.max(0, Math.round((base.totalMonthlyExact - simulated.totalMonthlyExact) * 12));

  // Combined financial savings with AC/solar non-overlapping bill math
  let savedRsYr = 0;
  if (idList.includes("shift_transit")) {
    const eff = getActionEffect(safe, "shift_transit");
    if (eff) savedRsYr += eff.extraRsYr;
  }
  const baseGridKwhYr = (safe.kwh + safe.acHours * AC_DEFAULT_KW * COOLING_DAYS_PER_MONTH) * (1 - safe.solarPct / 100) * 12;
  const simGridKwhYr = simulated.gridKwh * 12;
  savedRsYr += Math.max(0, Math.round((baseGridKwhYr - simGridKwhYr) * safe.tariff));

  if (idList.includes("plant_forward")) {
    const eff = getActionEffect(safe, "plant_forward");
    if (eff) savedRsYr += eff.extraRsYr;
  }
  if (idList.includes("waste_compost")) {
    const eff = getActionEffect(safe, "waste_compost");
    if (eff) savedRsYr += eff.extraRsYr;
  }
  if (idList.includes("bundle_orders")) {
    const eff = getActionEffect(safe, "bundle_orders");
    if (eff) savedRsYr += eff.extraRsYr;
  }

  return {
    baseline: base,
    simulated,
    savedKgYr,
    savedRsYr,
    newMonthlyExact: simulated.totalMonthlyExact,
    newMonthly: simulated.totalMonthly,
    projectedScore: simulated.score
  };
}

function generateRecommendations(rawProfile) {
  const safe = sanitizeProfile(rawProfile);
  const specs = [
    {
      id: "shift_transit",
      title: () => "Shift 70% of Commutes to Metro / EV Pool",
      desc: () => `Replacing ${TRANSPORT_FACTORS[safe.transport].label} trips with electric transit slashes tailpipe emissions while cutting fuel bills.`,
      effort: "High Impact"
    },
    {
      id: "rooftop_solar",
      title: (eff) => `Adopt Rooftop Solar / Green Tariff (+${eff.extraSolarPct}% Clean)`,
      desc: () => "Offset daytime grid electricity using community solar or PM Surya Ghar rooftop installation.",
      effort: "High Impact"
    },
    {
      id: "smart_cooling",
      title: () => "Set AC to 25°C + BLDC Fan Hybrid Cooling",
      desc: () => "BEE 24-25°C setting cuts compressor load (~30% illustrative) net of 35W BLDC fan draw.",
      effort: "Easy"
    },
    {
      id: "plant_forward",
      title: () => "Adopt 3 Plant-Forward Meals / Week",
      desc: () => "Replacing 3 high-emission meat meals/week with legumes, millets, and seasonal produce cuts food emissions.",
      effort: "Easy"
    },
    {
      id: "waste_compost",
      title: () => "Segregate Recyclables & Compost Kitchen Waste",
      desc: () => "Diverting wet organic waste from landfills prevents potent methane emissions.",
      effort: "Easy"
    },
    {
      id: "bundle_orders",
      title: () => "Consolidate Deliveries & Skip Express Packaging",
      desc: () => "Halving monthly parcels by batching weekly orders reduces packaging waste and last-mile transport.",
      effort: "Medium"
    }
  ];

  const candidates = [];
  for (const spec of specs) {
    const eff = getActionEffect(safe, spec.id);
    if (!eff) continue;
    const sim = simulateAdoptedPlan(safe, [spec.id]);
    if (sim.savedKgYr <= 0) continue;
    candidates.push({
      id: spec.id,
      title: spec.title(eff),
      desc: spec.desc(eff),
      co2Yr: sim.savedKgYr,
      rsYr: sim.savedRsYr,
      effort: spec.effort
    });
  }

  if (candidates.length < 6) {
    const eff = getActionEffect(safe, "led_standby");
    if (eff) {
      const sim = simulateAdoptedPlan(safe, ["led_standby"]);
      if (sim.savedKgYr > 0) {
        candidates.push({
          id: "led_standby",
          title: "Eliminate Standby Loads with Smart Power Strips",
          desc: "Auto-cut idle standby power (~4% non-AC load) from routers, monitors, and chargers overnight.",
          co2Yr: sim.savedKgYr,
          rsYr: sim.savedRsYr,
          effort: "Easy"
        });
      }
    }
  }

  return candidates.sort((a, b) => b.co2Yr - a.co2Yr).slice(0, 6);
}

// Lightweight Rule-Based + Fuzzy NLP Climate Advisor (not an LLM)
function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function askClimateAdvisor(rawText, rawProfile, metrics, recs) {
  const profile = sanitizeProfile(rawProfile);
  const lower = String(rawText || "").toLowerCase().trim();
  if (!lower) {
    return {
      intentId: "empty_input",
      confidence: 0,
      keywords: [],
      isFallback: true,
      html: `<strong>Please enter a climate or sustainability question.</strong><br />Try asking <em>"Analyze my footprint"</em>, <em>"Reduce transport emissions"</em>, or <em>"About SDG 13"</em>.`
    };
  }

  const stopwords = new Set(["how", "to", "the", "a", "an", "is", "are", "can", "i", "you", "my", "me", "in", "on", "for", "of", "what", "do", "does"]);
  const tokens = lower.replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter(Boolean);
  const contentTokens = tokens.filter((t) => !stopwords.has(t));

  const intents = [
    {
      id: "analyze_footprint",
      keywords: ["analyze", "footprint", "score", "status", "summary", "profile", "current", "report"],
      phrases: ["analyze my", "current carbon", "my footprint", "my score", "carbon footprint"],
      build: () => {
        const topRec = recs && recs[0];
        const recLine = topRec
          ? `<li><strong>Top AI Recommendation:</strong> <em>${topRec.title}</em> (est. ~${topRec.co2Yr} kg CO&#8322;e &amp; ₹${topRec.rsYr.toLocaleString("en-IN")}/yr).</li>`
          : `<li><strong>Top AI Recommendation:</strong> Your modeled footprint is already low-impact.</li>`;
        return `
          <strong>Live Footprint Analysis</strong>
          <ul>
            <li><strong>Total Footprint:</strong> ${metrics.totalMonthly} kg CO&#8322;e/month (${metrics.totalAnnualTonnes} tonnes/year) &mdash; Score: <strong>${metrics.score}/100</strong>.</li>
            <li><strong>Biggest Hotspot:</strong> <strong>${metrics.topSector.name}</strong> at <strong>${metrics.topSector.kg} kg CO&#8322;e/mo</strong>.</li>
            ${recLine}
          </ul>
        `;
      }
    },
    {
      id: "transport_advice",
      keywords: ["transport", "commute", "car", "petrol", "diesel", "bike", "ev", "metro", "bus", "travel", "driving"],
      phrases: ["reduce transport", "commute emissions", "electric vehicle"],
      build: () => {
        const trKg = metrics.sectors.find((s) => s.id === "transport").kg;
        const trRec = (recs || []).find((r) => r.id === "shift_transit");
        const shiftText = trRec
          ? `Shifting 70% of commutes to Metro/EV saves an estimated <strong>${trRec.co2Yr} kg CO&#8322;e/year</strong> (~₹${trRec.rsYr.toLocaleString("en-IN")}/yr).`
          : `You are already using a low-carbon commute mode (<strong>${metrics.transportLabel}</strong>).`;
        return `
          <strong>Transport Decarbonization Advice</strong>
          <ul>
            <li>Your current mode (<strong>${metrics.transportLabel}</strong>, ${profile.km} km/day over 26 days/mo) emits <strong>${trKg} kg CO&#8322;e/month</strong>.</li>
            <li>${shiftText}</li>
          </ul>
        `;
      }
    },
    {
      id: "energy_solar",
      keywords: ["solar", "electricity", "energy", "power", "kwh", "ac", "cooling", "fan", "appliance", "grid", "bill"],
      phrases: ["rooftop solar", "home energy", "electricity bill", "save energy"],
      build: () => {
        const enKg = metrics.sectors.find((s) => s.id === "energy").kg;
        const solarRec = (recs || []).find((r) => r.id === "rooftop_solar");
        const acRec = (recs || []).find((r) => r.id === "smart_cooling");
        const solarLine = solarRec
          ? `<li><strong>${solarRec.title}:</strong> Estimated savings of <strong>${solarRec.co2Yr} kg CO&#8322;e/year</strong> (~₹${solarRec.rsYr.toLocaleString("en-IN")}/yr).</li>`
          : `<li>Your clean solar share is already high at <strong>${profile.solarPct}%</strong>.</li>`;
        const acLine = acRec
          ? `<li><strong>${acRec.title}:</strong> Saves ~<strong>${acRec.co2Yr} kg CO&#8322;e/year</strong> individually.</li>`
          : "";
        return `
          <strong>Home Energy &amp; Solar Optimization</strong>
          <ul>
            <li>Home energy (${profile.kwh} non-AC kWh/mo + ${profile.acHours}h/day AC @ 1.2 kW, ${profile.solarPct}% solar, CEA v22.0 0.675 kg CO&#8322;/kWh) emits <strong>${enKg} kg CO&#8322;/month</strong>.</li>
            ${solarLine}
            ${acLine}
          </ul>
        `;
      }
    },
    {
      id: "diet_waste",
      keywords: ["diet", "food", "meat", "vegan", "vegetarian", "waste", "compost", "plastic", "parcel", "delivery", "recycle"],
      phrases: ["food waste", "plant based", "reduce waste"],
      build: () => {
        const dtKg = metrics.sectors.find((s) => s.id === "diet").kg;
        const plantRec = (recs || []).find((r) => r.id === "plant_forward");
        const dietLine = plantRec
          ? `Your <strong>${metrics.dietLabel}</strong> emits ~<strong>${dtKg} kg CO&#8322;e/month</strong>; shifting 3 meat meals/week saves an estimated <strong>${plantRec.co2Yr} kg CO&#8322;e/year</strong>.`
          : `Your <strong>${metrics.dietLabel}</strong> is already low-carbon at ~<strong>${dtKg} kg CO&#8322;e/month</strong>.`;
        return `
          <strong>Diet &amp; Circular Waste Guidance</strong>
          <ul>
            <li>${dietLine}</li>
            <li>Recycling/composting rate: <strong>${profile.wastePct}%</strong>; monthly parcels: <strong>${profile.deliveries}</strong> (modeled at ${PARCEL_KG_PER_ITEM} kg CO&#8322;e/parcel incl. last-mile + packaging).</li>
          </ul>
        `;
      }
    },
    {
      id: "sdg13_info",
      keywords: ["sdg", "sdg13", "climate", "paris", "goal", "un", "action", "global", "warming", "carbon"],
      phrases: ["sdg 13", "climate action", "paris target"],
      build: () => `
        <strong>UN SDG 13: Climate Action</strong>
        <ul>
          <li><strong>Goal:</strong> Urgent action to combat climate change (Target 13.3: climate awareness, mitigation education &amp; capacity).</li>
          <li><strong>EcoPulse Benchmark (180 kg/mo):</strong> Illustrative per-capita monthly benchmark (~2.16 t/yr); not an official UN or Paris Agreement limit.</li>
          <li><strong>Your Status:</strong> Currently <strong>${metrics.gap > 0 ? metrics.gap + " kg above" : Math.abs(metrics.gap) + " kg below"}</strong> the 180 kg/mo benchmark.</li>
        </ul>
      `
    },
    {
      id: "greeting",
      keywords: ["hi", "hello", "hey", "help", "start"],
      phrases: ["who are you", "what can you do"],
      build: () => `
        Hello! I am <strong>EcoPulse Climate Advisor</strong> (a lightweight rule-based &amp; fuzzy NLP engine). Ask me to analyze your live footprint, optimize transport or home energy/solar, or explain UN SDG 13 targets.
      `
    }
  ];

  let best = null;
  let bestScore = 0;
  let matched = [];

  for (const intent of intents) {
    let score = 0;
    const hit = new Set();

    for (const p of intent.phrases) {
      if (lower.includes(p)) {
        score += 1.7;
        hit.add(p);
      }
    }
    for (const tok of tokens) {
      if (intent.keywords.includes(tok)) {
        score += 1.0;
        hit.add(tok);
      } else if (tok.length >= 5) {
        for (const kw of intent.keywords) {
          if (kw.length >= 5 && levenshtein(tok, kw) <= 1) {
            score += 0.75;
            hit.add(`${tok}~${kw}`);
            break;
          }
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = intent;
      matched = Array.from(hit);
    }
  }

  const confidence = Math.min(0.99, bestScore / Math.max(1.2, Math.max(1, contentTokens.length) * 0.45));

  if (!best || bestScore < 0.75 || confidence < 0.35) {
    return {
      intentId: "fallback",
      confidence: Number((bestScore > 0 ? Math.min(0.32, confidence) : 0.08).toFixed(2)),
      keywords: [],
      isFallback: true,
      html: `
        <strong>I couldn't match that to a climate or sustainability topic.</strong><br />
        Try asking me to <em>"Analyze my footprint"</em>, <em>"Reduce transport emissions"</em>, <em>"Rooftop solar savings"</em>, or <em>"About SDG 13"</em>.
      `
    };
  }

  return {
    intentId: best.id,
    confidence: Number(confidence.toFixed(2)),
    keywords: matched,
    isFallback: false,
    html: best.build()
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    TRANSPORT_FACTORS,
    DIET_MONTHLY_KG,
    PETROL_KG_CO2_PER_LITRE,
    EV_KWH_PER_KM,
    GRID_KG_PER_KWH,
    BLDC_FAN_KW,
    DEFAULT_GRID_TARIFF_RS_PER_KWH,
    BASE_WASTE_EMISSIONS_KG_CO2E_PER_MONTH,
    PARCEL_KG_PER_ITEM,
    ECOPULSE_MONTHLY_BENCHMARK_KG,
    sanitizeProfile,
    computeSustainabilityScore,
    computeFootprint,
    simulateAdoptedPlan,
    generateRecommendations,
    levenshtein,
    askClimateAdvisor
  };
}
