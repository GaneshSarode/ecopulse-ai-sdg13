/**
 * EcoPulse AI — Carbon Emission Model, Action Recommender & Context-Aware NLP Advisor
 * Aligned with UN SDG 13: Climate Action
 */

const TRANSPORT_FACTORS = {
  petrol_car: { label: "Petrol Car / Solo SUV", kgPerKm: 0.192, costPerKm: 8.5 },
  diesel_car: { label: "Diesel Car", kgPerKm: 0.171, costPerKm: 7.2 },
  motorbike: { label: "Petrol Two-Wheeler", kgPerKm: 0.084, costPerKm: 3.1 },
  ev: { label: "Electric Vehicle (EV)", kgPerKm: 0.048, costPerKm: 1.4 },
  public_transit: { label: "Metro / Electric Bus", kgPerKm: 0.032, costPerKm: 1.8 },
  walk_cycle: { label: "Walking / Cycling", kgPerKm: 0.0, costPerKm: 0.0 }
};

const DIET_MONTHLY_KG = {
  meat_heavy: { label: "High-Meat Diet", kg: 145 },
  balanced: { label: "Balanced / Occasional Meat", kg: 95 },
  vegetarian: { label: "Vegetarian", kg: 62 },
  vegan: { label: "Plant-Based / Vegan", kg: 44 }
};

// CEA Version 22.0 weighted grid emission factor for FY 2025-26: 0.675 tCO2/MWh (0.675 kg CO2/kWh)
// Note: CEA reports CO2 (not total CO2e); prior FY 2024-25 weighted grid factor was ~0.71 kg CO2/kWh.
const GRID_KG_PER_KWH = 0.675;
// Project-defined illustrative per-capita monthly benchmark (~2.16 t/yr); not an official Paris Agreement limit.
const ECOPULSE_MONTHLY_BENCHMARK_KG = 180;

function computeFootprint(profile) {
  const tr = TRANSPORT_FACTORS[profile.transport] || TRANSPORT_FACTORS.petrol_car;
  const diet = DIET_MONTHLY_KG[profile.diet] || DIET_MONTHLY_KG.balanced;

  const monthlyKm = profile.km * 26; // 26 active commute days/month
  const transportKg = monthlyKm * tr.kgPerKm;

  const acExtraKwh = profile.acHours * 1.2 * 30;
  const totalKwh = profile.kwh + acExtraKwh;
  const gridFraction = Math.max(0, 1 - profile.solarPct / 100);
  const energyKg = totalKwh * gridFraction * GRID_KG_PER_KWH;

  const dietKg = diet.kg;

  const baseWasteKg = 36 * (1 - (profile.wastePct / 100) * 0.65);
  const parcelKg = profile.deliveries * 1.35;
  const lifestyleKg = baseWasteKg + parcelKg;

  const totalMonthly = transportKg + energyKg + dietKg + lifestyleKg;
  const totalAnnualTonnes = (totalMonthly * 12) / 1000;

  // Score: 100 when <= 100 kg/mo, scales down smoothly
  const score = Math.max(12, Math.min(98, Math.round(115 - totalMonthly * 0.22)));
  const gap = Math.round(totalMonthly - ECOPULSE_MONTHLY_BENCHMARK_KG);

  const sectors = [
    { id: "transport", name: "Transport & Commute", kg: Math.round(transportKg), color: "#0f766e" },
    { id: "energy", name: "Home Energy & Cooling", kg: Math.round(energyKg), color: "#1d6a46" },
    { id: "diet", name: "Diet & Food Supply", kg: Math.round(dietKg), color: "#10b981" },
    { id: "lifestyle", name: "Waste & Deliveries", kg: Math.round(lifestyleKg), color: "#65a30d" }
  ];

  const topSector = [...sectors].sort((a, b) => b.kg - a.kg)[0];

  return {
    totalMonthly: Math.round(totalMonthly),
    totalAnnualTonnes: Number(totalAnnualTonnes.toFixed(2)),
    score,
    gap,
    sectors,
    topSector,
    transportLabel: tr.label,
    dietLabel: diet.label
  };
}

function generateRecommendations(profile, metrics) {
  const candidates = [];

  if (["petrol_car", "diesel_car", "motorbike"].includes(profile.transport) && profile.km >= 4) {
    const cur = TRANSPORT_FACTORS[profile.transport];
    const transit = TRANSPORT_FACTORS.public_transit;
    const savedKgYr = Math.round(profile.km * 26 * 12 * (cur.kgPerKm - transit.kgPerKm) * 0.7);
    const savedRsYr = Math.round(profile.km * 26 * 12 * Math.max(0, cur.costPerKm - transit.costPerKm) * 0.7);
    candidates.push({
      id: "shift_transit",
      title: "Shift 70% of Commutes to Metro / EV Pool",
      desc: `Replacing ${cur.label} trips with electric transit slashes tailpipe emissions while cutting fuel bills.`,
      co2Yr: Math.max(120, savedKgYr),
      rsYr: Math.max(2400, savedRsYr),
      effort: "High Impact"
    });
  }

  if (profile.solarPct < 60) {
    const extraSolarShare = Math.min(50, 75 - profile.solarPct) / 100;
    const savedKgYr = Math.round((profile.kwh + profile.acHours * 36) * extraSolarShare * GRID_KG_PER_KWH * 12);
    const savedRsYr = Math.round((profile.kwh + profile.acHours * 36) * extraSolarShare * 7.5 * 12);
    candidates.push({
      id: "rooftop_solar",
      title: "Adopt Rooftop Solar / Green Tariff (+40% Clean)",
      desc: "Offset daytime grid electricity using community solar or PM Surya Ghar rooftop installation.",
      co2Yr: Math.max(180, savedKgYr),
      rsYr: Math.max(3600, savedRsYr),
      effort: "High Impact"
    });
  }

  if (profile.acHours >= 3) {
    const savedKgYr = Math.round((profile.acHours * 0.35) * 1.2 * 30 * 12 * (1 - profile.solarPct / 100) * GRID_KG_PER_KWH);
    const savedRsYr = Math.round((profile.acHours * 0.35) * 1.2 * 30 * 12 * 7.5);
    candidates.push({
      id: "smart_cooling",
      title: "Set AC to 25°C + BLDC Fan Hybrid Cooling",
      desc: "Raising AC thermostat by 2°C with ceiling fan circulation cuts cooling electricity by ~30–35%.",
      co2Yr: Math.max(95, savedKgYr),
      rsYr: Math.max(2200, savedRsYr),
      effort: "Easy"
    });
  }

  if (["meat_heavy", "balanced"].includes(profile.diet)) {
    const diff = profile.diet === "meat_heavy" ? 50 : 28;
    candidates.push({
      id: "plant_forward",
      title: "Adopt 3 Plant-Forward Meals / Week",
      desc: "Replacing high-emission meat meals with legumes, millets, and seasonal produce cuts food emissions.",
      co2Yr: diff * 12,
      rsYr: 4800,
      effort: "Easy"
    });
  }

  if (profile.wastePct < 80) {
    const delta = Math.round(((85 - profile.wastePct) / 100) * 36 * 0.65 * 12);
    candidates.push({
      id: "waste_compost",
      title: "Segregate Recyclables & Compost Kitchen Waste",
      desc: "Diverting wet organic waste from landfills prevents potent methane emissions.",
      co2Yr: Math.max(85, delta),
      rsYr: 1200,
      effort: "Easy"
    });
  }

  if (profile.deliveries >= 4) {
    const savedKgYr = Math.round(profile.deliveries * 0.45 * 1.35 * 12);
    candidates.push({
      id: "bundle_orders",
      title: "Consolidate Deliveries & Skip Express Packaging",
      desc: "Batching weekly orders into single deliveries reduces last-mile van trips and cardboard waste.",
      co2Yr: Math.max(45, savedKgYr),
      rsYr: 1500,
      effort: "Medium"
    });
  }

  // Ensure at least 6 rich cards are always available
  if (candidates.length < 6) {
    candidates.push({
      id: "led_standby",
      title: "Eliminate Vampire Loads with Smart Power Strips",
      desc: "Auto-cut idle standby power from routers, monitors, and chargers overnight.",
      co2Yr: 110,
      rsYr: 1400,
      effort: "Easy"
    });
  }

  return candidates.sort((a, b) => b.co2Yr - a.co2Yr).slice(0, 6);
}

// Rule-Based + Fuzzy NLP Climate Advisor
function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function askClimateAdvisor(rawText, profile, metrics, recs) {
  const lower = rawText.toLowerCase().trim();
  const tokens = lower.replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter(Boolean);

  const intents = [
    {
      id: "analyze_footprint",
      keywords: ["analyze", "footprint", "score", "status", "summary", "profile", "emissions", "current", "report"],
      phrases: ["analyze my", "current carbon", "my footprint", "my score"],
      build: () => {
        const topRec = recs[0];
        return `
          <strong>Live Footprint Analysis</strong>
          <ul>
            <li><strong>Total Footprint:</strong> ${metrics.totalMonthly} kg CO&#8322;e/month (${metrics.totalAnnualTonnes} tonnes/year) &mdash; Score: <strong>${metrics.score}/100</strong>.</li>
            <li><strong>Biggest Hotspot:</strong> <strong>${metrics.topSector.name}</strong> at <strong>${metrics.topSector.kg} kg CO&#8322;e/mo</strong>.</li>
            <li><strong>Top AI Recommendation:</strong> <em>${topRec.title}</em> (saves ~${topRec.co2Yr} kg CO&#8322;e &amp; ₹${topRec.rsYr.toLocaleString("en-IN")}/yr).</li>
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
        return `
          <strong>Transport Decarbonization Advice</strong>
          <ul>
            <li>Your current mode (<strong>${metrics.transportLabel}</strong>, ${profile.km} km/day) emits <strong>${trKg} kg CO&#8322;e/month</strong>.</li>
            <li>Switching even 3 days/week to Metro/Electric Bus or carpooling cuts transport CO&#8322;e by up to <strong>60–75%</strong>.</li>
            <li>Maintaining proper tire pressure and eco-driving speeds saves an additional 8–10% fuel.</li>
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
        return `
          <strong>Home Energy &amp; Solar Optimization</strong>
          <ul>
            <li>Home energy (${profile.kwh} kWh/mo + ${profile.acHours}h/day AC, ${profile.solarPct}% solar) emits <strong>${enKg} kg CO&#8322;e/month</strong>.</li>
            <li>Setting AC to <strong>25°C</strong> paired with a BLDC fan reduces cooling load by ~30%.</li>
            <li>Increasing rooftop solar share to 60%+ can eliminate over <strong>${Math.round(enKg * 0.55 * 12)} kg CO&#8322;e/year</strong>.</li>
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
        return `
          <strong>Diet &amp; Circular Waste Guidance</strong>
          <ul>
            <li>Your <strong>${metrics.dietLabel}</strong> contributes <strong>${dtKg} kg CO&#8322;e/month</strong>. Swapping 3 meat meals/week for plant proteins saves ~350–600 kg CO&#8322;e/year.</li>
            <li>Your recycling/composting rate is <strong>${profile.wastePct}%</strong>; pushing above 80% cuts landfill methane emissions.</li>
            <li>Consolidating your ${profile.deliveries} monthly parcels avoids extra last-mile packaging waste.</li>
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
          <li><strong>Goal:</strong> Take urgent action to combat climate change and its impacts (Target 13.3 focuses on climate education &amp; awareness).</li>
          <li><strong>EcoPulse Benchmark (180 kg/mo):</strong> The Paris Agreement sets global temperature goals (well below 2&deg;C, pursuing 1.5&deg;C) without prescribing a universal personal limit. EcoPulse uses <strong>180 kg CO&#8322;e/month</strong> (~2.16 t/yr) as an illustrative project benchmark.</li>
          <li><strong>Your Status:</strong> You are currently <strong>${metrics.gap > 0 ? metrics.gap + " kg above" : Math.abs(metrics.gap) + " kg below"}</strong> the 180 kg/mo project benchmark.</li>
        </ul>
      `
    },
    {
      id: "greeting",
      keywords: ["hi", "hello", "hey", "help", "start"],
      phrases: ["who are you", "what can you do"],
      build: () => `
        Hello! I am <strong>EcoPulse Climate Advisor</strong>. Ask me to analyze your live carbon footprint, optimize transport or home energy/solar, or explain UN SDG 13 targets.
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

  const confidence = Math.min(0.99, bestScore / Math.max(1.4, tokens.length * 0.45));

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
