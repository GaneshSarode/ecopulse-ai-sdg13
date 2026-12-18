const assert = require("assert");
const engine = require("../ai-engine.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const urban = {
  transport: "petrol_car",
  km: 18,
  kwh: 260,
  solarPct: 10,
  diet: "balanced",
  wastePct: 35,
  deliveries: 8,
  acHours: 5
};

test("1. Monthly emission calculation matches factor breakdown", () => {
  const m = engine.computeFootprint(urban);
  const tr = 18 * 26 * 0.192;
  const en = (260 + 5 * 1.2 * 30) * 0.9 * 0.675;
  const diet = 95;
  const life = 36 * (1 - 0.35 * 0.65) + 8 * 0.65;
  assert.strictEqual(m.totalMonthly, Math.round(tr + en + diet + life));
});

test("2. Annual conversion is monthlyExact * 12 / 1000", () => {
  const m = engine.computeFootprint(urban);
  assert.strictEqual(m.totalAnnualTonnes, Number(((m.totalMonthlyExact * 12) / 1000).toFixed(2)));
});

test("3. Transport factors for all 6 modes", () => {
  const expected = { petrol_car: 0.192, diesel_car: 0.171, motorbike: 0.0505, ev: 0.0945, public_transit: 0.032, walk_cycle: 0.0 };
  for (const [mode, factor] of Object.entries(expected)) {
    const m = engine.computeFootprint({ ...urban, transport: mode, km: 10, kwh: 0, acHours: 0, deliveries: 0, wastePct: 100 });
    assert.strictEqual(m.sectors.find((s) => s.id === "transport").kg, Math.round(10 * 26 * factor));
  }
});

test("4. AC electricity calculation uses 1.2 kW * 30 days separately from non-AC kWh", () => {
  const base = engine.computeFootprint({ ...urban, kwh: 200, acHours: 0, solarPct: 0 });
  const withAc = engine.computeFootprint({ ...urban, kwh: 200, acHours: 5, solarPct: 0 });
  const deltaKwh = withAc.totalKwh - base.totalKwh;
  assert.strictEqual(deltaKwh, 180);
  const enBase = base.sectors.find((s) => s.id === "energy").exactKg;
  const enAc = withAc.sectors.find((s) => s.id === "energy").exactKg;
  assert(Math.abs((enAc - enBase) - 180 * 0.675) < 1e-6);
});

test("5. Non-AC electricity is not double counted when AC is 0", () => {
  const m = engine.computeFootprint({ ...urban, kwh: 100, acHours: 0, solarPct: 0 });
  assert.strictEqual(m.totalKwh, 100);
});

test("6. 100% rooftop solar zeroes grid electricity emissions", () => {
  const m = engine.computeFootprint({ ...urban, solarPct: 100 });
  assert.strictEqual(m.sectors.find((s) => s.id === "energy").kg, 0);
});

test("7. Diet emission tiers match documented values", () => {
  const tiers = { meat_heavy: 145, balanced: 95, vegetarian: 62, vegan: 44 };
  for (const [diet, kg] of Object.entries(tiers)) {
    const m = engine.computeFootprint({ ...urban, diet });
    assert.strictEqual(m.sectors.find((s) => s.id === "diet").kg, kg);
  }
});

test("8. Parcel delivery emissions use documented 0.65 kg/parcel", () => {
  const p0 = engine.computeFootprint({ ...urban, deliveries: 0, wastePct: 0 });
  const p10 = engine.computeFootprint({ ...urban, deliveries: 10, wastePct: 0 });
  const d0 = p0.sectors.find((s) => s.id === "lifestyle").exactKg;
  const d10 = p10.sectors.find((s) => s.id === "lifestyle").exactKg;
  assert(Math.abs((d10 - d0) - 6.5) < 1e-6);
});

test("9. Waste recycling reduces 36 kg baseline by up to 65%", () => {
  const w0 = engine.computeFootprint({ ...urban, wastePct: 0, deliveries: 0 }).sectors.find((s) => s.id === "lifestyle").exactKg;
  const w100 = engine.computeFootprint({ ...urban, wastePct: 100, deliveries: 0 }).sectors.find((s) => s.id === "lifestyle").exactKg;
  assert(Math.abs(w0 - 36) < 1e-6);
  assert(Math.abs(w100 - 36 * 0.35) < 1e-6);
});

test("10. Sustainability Score monotonicity and [0, 100] bounds", () => {
  assert.strictEqual(engine.computeSustainabilityScore(0), 100);
  assert.strictEqual(engine.computeSustainabilityScore(80), 100);
  assert.strictEqual(engine.computeSustainabilityScore(180), 80);
  assert.strictEqual(engine.computeSustainabilityScore(580), 0);
  assert.strictEqual(engine.computeSustainabilityScore(2000), 0);
  assert(engine.computeSustainabilityScore(150) > engine.computeSustainabilityScore(300));
});

test("11. Sanitization guards negative, NaN, Infinity, and out-of-range inputs", () => {
  const bad = engine.sanitizeProfile({ km: -15, kwh: NaN, solarPct: 250, wastePct: -10, deliveries: Infinity, acHours: 40 });
  assert.strictEqual(bad.km, 0);
  assert.strictEqual(bad.kwh, 0);
  assert.strictEqual(bad.solarPct, 100);
  assert.strictEqual(bad.wastePct, 0);
  assert.strictEqual(bad.deliveries, 0);
  assert.strictEqual(bad.acHours, 24);
});

test("12. Minimal profile avoids arbitrary minimum savings inflation", () => {
  const tiny = { transport: "motorbike", km: 4, kwh: 50, solarPct: 50, diet: "balanced", wastePct: 70, deliveries: 3, acHours: 1 };
  const m = engine.computeFootprint(tiny);
  const recs = engine.generateRecommendations(tiny);
  const trRec = recs.find((r) => r.id === "shift_transit");
  const maxPossibleTrYr = m.sectors.find((s) => s.id === "transport").exactKg * 12;
  assert(trRec.co2Yr < maxPossibleTrYr);
  assert(trRec.co2Yr < 120); // Previously inflated to 120 floor!
});

test("13. Non-applicable recommendations are omitted instead of faking savings", () => {
  const zero = { transport: "walk_cycle", km: 0, kwh: 0, solarPct: 100, diet: "vegan", wastePct: 90, deliveries: 0, acHours: 0 };
  const recs = engine.generateRecommendations(zero);
  assert.strictEqual(recs.length, 0);
});

test("14. Overlapping Solar + AC cooling actions never double count", () => {
  const simSolar = engine.simulateAdoptedPlan(urban, ["rooftop_solar"]).savedKgYr;
  const simAc = engine.simulateAdoptedPlan(urban, ["smart_cooling"]).savedKgYr;
  const simBoth = engine.simulateAdoptedPlan(urban, ["rooftop_solar", "smart_cooling"]).savedKgYr;
  const baselineEnergyYr = engine.computeFootprint(urban).sectors.find((s) => s.id === "energy").exactKg * 12;
  assert(simBoth < simSolar + simAc);
  assert(simBoth <= baselineEnergyYr);
});

test("15. Combined adopted actions never exceed total baseline emissions", () => {
  const allIds = engine.generateRecommendations(urban).map((r) => r.id);
  const simAll = engine.simulateAdoptedPlan(urban, allIds);
  assert(simAll.savedKgYr <= simAll.baseline.totalMonthlyExact * 12);
  assert(simAll.newMonthlyExact >= 0);
});

test("16. Financial savings scale proportionally with reduced grid kWh and transit km", () => {
  const lowUse = engine.generateRecommendations({ ...urban, km: 5, kwh: 40, acHours: 0 });
  const highUse = engine.generateRecommendations({ ...urban, km: 30, kwh: 400, acHours: 6 });
  assert(highUse.find((r) => r.id === "shift_transit").rsYr > lowUse.find((r) => r.id === "shift_transit").rsYr);
  assert(highUse.find((r) => r.id === "rooftop_solar").rsYr > lowUse.find((r) => r.id === "rooftop_solar").rsYr);
});

test("17. Climate Advisor recognizes core intents with live numbers", () => {
  const m = engine.computeFootprint(urban);
  const recs = engine.generateRecommendations(urban);
  const res = engine.askClimateAdvisor("Analyze my carbon footprint", urban, m, recs);
  assert.strictEqual(res.intentId, "analyze_footprint");
  assert.strictEqual(res.isFallback, false);
  assert(res.html.includes(`${m.totalMonthly}`));
});

test("18. Climate Advisor typo tolerance via Levenshtein distance", () => {
  const m = engine.computeFootprint(urban);
  const recs = engine.generateRecommendations(urban);
  const res = engine.askClimateAdvisor("How to reduce transprot emisions", urban, m, recs);
  assert.strictEqual(res.intentId, "transport_advice");
  assert.strictEqual(res.isFallback, false);
});

test("19. Climate Advisor triggers fallback cleanly on unrelated prompt", () => {
  const m = engine.computeFootprint(urban);
  const recs = engine.generateRecommendations(urban);
  const res = engine.askClimateAdvisor("Can you solve my calculus homework?", urban, m, recs);
  assert.strictEqual(res.intentId, "fallback");
  assert.strictEqual(res.isFallback, true);
});

test("20. Climate Advisor handles empty input safely", () => {
  const m = engine.computeFootprint(urban);
  const res = engine.askClimateAdvisor("   ", urban, m, []);
  assert.strictEqual(res.intentId, "empty_input");
  assert.strictEqual(res.isFallback, true);
});

test("21. EV factor reconciles 0.14 kWh/km x 0.675 kg CO2/kWh CEA grid factor", () => {
  assert(Math.abs(engine.TRANSPORT_FACTORS.ev.kgPerKm - engine.EV_KWH_PER_KM * engine.GRID_KG_PER_KWH) < 1e-4);
});

test("22. Two-wheeler factor reconciles 2.27193 kg CO2/L / 45 km/L", () => {
  assert(Math.abs(engine.TRANSPORT_FACTORS.motorbike.kgPerKm - engine.PETROL_KG_CO2_PER_LITRE / 45) < 1e-4);
});

test("23. Waste baseline constant explicitly measures CO2e emissions not physical mass", () => {
  assert.strictEqual(engine.BASE_WASTE_EMISSIONS_KG_CO2E_PER_MONTH, 36);
});

test("24. AC hybrid cooling deducts 35W BLDC fan electricity draw from 30% AC saving", () => {
  const recs = engine.generateRecommendations({ ...urban, solarPct: 0, acHours: 5 });
  const acRec = recs.find((r) => r.id === "smart_cooling");
  const expectedNetKwhYr = (5 * 1.2 * 0.3 - 5 * 0.035) * 30 * 12;
  assert.strictEqual(acRec.co2Yr, Math.round(expectedNetKwhYr * engine.GRID_KG_PER_KWH));
});

test("25. Configurable electricity tariff scales financial savings proportionally", () => {
  const recsLow = engine.generateRecommendations({ ...urban, tariff: 5 });
  const recsHigh = engine.generateRecommendations({ ...urban, tariff: 10 });
  assert.strictEqual(recsHigh.find((r) => r.id === "rooftop_solar").rsYr, recsLow.find((r) => r.id === "rooftop_solar").rsYr * 2);
});

test("26. Plant-forward, composting, and parcel cost savings match bounded illustrative estimates", () => {
  const recs = engine.generateRecommendations(urban);
  assert.strictEqual(recs.find((r) => r.id === "plant_forward").rsYr, 3200);
  assert.strictEqual(recs.find((r) => r.id === "bundle_orders").rsYr, 960);
});

console.log(`ALL_TESTS_PASSED=${passed}`);
