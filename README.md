# EcoPulse AI — Carbon Footprint Analyzer & Climate Advisor (UN SDG 13)

**Live Demo:** https://ecopulse-ai-sdg13.vercel.app  
**GitHub Repository:** https://github.com/GaneshSarode/ecopulse-ai-sdg13  
**Aligned SDG:** United Nations Sustainable Development Goal 13 — Climate Action (Target 13.3)

## Overview
EcoPulse AI is an interactive web application built to raise climate awareness and help urban households, commuters, and students identify their highest carbon emission hotspots and simulate cost-effective reduction actions. It runs 100% locally in the browser with no paid LLM keys, telemetry, or external utility meter connections.

## Key Features
1. **Interactive Carbon Dashboard & Boundary Clarity:** Real-time sliders for round-trip daily commute distance, **monthly non-AC electricity (excl. AC)**, rooftop solar share, daily AC usage, diet, recycling rate, and parcel deliveries, with quick profile presets (*Urban Commuter*, *Campus Student*, *Eco-Conscious*).
2. **EcoPulse Sustainability Score & Benchmark Gap:** Linear `0–100` score (`100` at `<=80 kg/mo`, `80` at the `180 kg/mo` illustrative EcoPulse benchmark, `0` at `>=580 kg/mo`) plus sector breakdown and an illustrative 6-month trajectory SVG chart.
3. **Context-Aware AI Climate Advisor:** Lightweight rule-based intent scoring + Damerau-Levenshtein fuzzy typo tolerance that reads the live dashboard state, validates empty inputs cleanly, and returns a polite fallback for out-of-scope prompts.
4. **Non-Overlapping Action & Savings Simulator:** Computes physical post-adoption emissions via sequential simulation (`simulateAdoptedPlan`), ensuring overlapping actions (e.g., Rooftop Solar + AC 25°C + 35W BLDC Fan) never double-count or exceed baseline emissions.
5. **SDG 13 Methodology & Resource Hub:** Documents all formulas and links directly to UN SDG 13, PM Surya Ghar Rooftop Solar, and BEE Star-Rated Appliances.

## Technology Stack
- **Frontend:** Semantic HTML5, Responsive CSS3 (Grid/Flexbox), Custom Inline SVG Charts
- **Engine & NLP:** Vanilla JavaScript (ES6+) — `ai-engine.js` & `app.js`
- **Testing & CI:** Node.js unit test suite (`tests/engine.test.js` — 26 checks) + GitHub Actions (`.github/workflows/ci.yml`)
- **Deployment:** Vercel Static Production Hosting

## Emission Calculation Methodology & Sources
- **Electricity (`0.675 kg CO₂/kWh`):** Uses India's **Central Electricity Authority (CEA) CO₂ Baseline Database Version 22.0 (FY 2025–26)** (`0.675 tCO₂/MWh`, noting CEA reports operational `CO₂` rather than total `CO₂e`). Non-AC electricity is separated from AC consumption (`acHours * 1.2 kW * 30`) to prevent double-counting, with a configurable residential tariff (`tariff`, default illustrative `₹7.50/kWh`).
- **AC Hybrid Cooling (`smart_cooling`):** Models BEE 24–25°C setpoint reduction (~30% illustrative compressor saving) net of continuous **35W (`0.035 kW`) BLDC fan draw** over active hours.
- **Transport (`daily_km * 26 * factor`):** Operational factors reconciled directly with fuel/grid math: Petrol Car `0.192`, Diesel `0.171`, Petrol Two-Wheeler `0.0505` (`2.27193 kg CO₂/L ÷ 45 km/L`, WRI India 2015 operational factor), Compact EV `0.0945` (`0.14 kWh/km × 0.675` CEA grid factor, excl. battery LCA/T&D), Metro/Bus `0.032` (passenger-km).
- **Diet & Waste (`44–145 kg CO₂e/mo` & `36 kg CO₂e/mo` emission baseline):** Illustrative personal food-footprint tiers (Poore & Nemecek / OWID) and modeled waste-emission baseline (`BASE_WASTE_EMISSIONS_KG_CO2E_PER_MONTH = 36`, up to 65% diversion via recycling/composting, IPCC Vol. 5 context — NOT physical waste mass). Financial estimates (plant-forward ₹3,200–4,800/yr, composting ₹1,200/yr, parcel ₹20/parcel) are illustrative estimates only.
- **Parcels (`0.65 kg CO₂e/parcel`):** Combines Stand.earth / Clean Mobility Collective (2022) India last-mile (`~0.285 kg CO₂`) with a `0.365 kg` project assumption for packaging & reverse logistics (excluding manufacturing).
- **180 kg/mo Benchmark:** Strictly an illustrative EcoPulse project benchmark (~2.16 t/yr), not an official UN or Paris Agreement personal cap.

## Local Execution & Testing
```bash
# Run automated unit tests (26 checks)
node tests/engine.test.js

# Serve locally
python -m http.server 8000
```
