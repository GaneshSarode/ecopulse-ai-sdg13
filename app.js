/**
 * EcoPulse AI — UI Controller, SVG Trajectory Chart & Interactive Simulation
 */

const PRESETS = {
  urban: { transport: "petrol_car", km: 18, kwh: 260, solarPct: 10, diet: "balanced", wastePct: 35, deliveries: 8, acHours: 5 },
  student: { transport: "public_transit", km: 12, kwh: 110, solarPct: 5, diet: "vegetarian", wastePct: 50, deliveries: 5, acHours: 2 },
  eco: { transport: "ev", km: 14, kwh: 160, solarPct: 65, diet: "vegan", wastePct: 85, deliveries: 2, acHours: 2 }
};

let profile = { ...PRESETS.urban };
let adoptedIds = new Set();
let latestMetrics = null;
let latestRecs = [];

// DOM References
const inpTransport = document.getElementById("inp-transport");
const inpKm = document.getElementById("inp-km");
const inpKwh = document.getElementById("inp-kwh");
const inpSolar = document.getElementById("inp-solar");
const inpDiet = document.getElementById("inp-diet");
const inpWaste = document.getElementById("inp-waste");
const inpDeliveries = document.getElementById("inp-deliveries");
const inpAc = document.getElementById("inp-ac");

function syncInputsFromProfile() {
  inpTransport.value = profile.transport;
  inpKm.value = profile.km;
  inpKwh.value = profile.kwh;
  inpSolar.value = profile.solarPct;
  inpDiet.value = profile.diet;
  inpWaste.value = profile.wastePct;
  inpDeliveries.value = profile.deliveries;
  inpAc.value = profile.acHours;
  updateRangeLabels();
}

function readProfileFromInputs() {
  profile = sanitizeProfile({
    transport: inpTransport.value,
    km: Number(inpKm.value),
    kwh: Number(inpKwh.value),
    solarPct: Number(inpSolar.value),
    diet: inpDiet.value,
    wastePct: Number(inpWaste.value),
    deliveries: Number(inpDeliveries.value),
    acHours: Number(inpAc.value)
  });
  updateRangeLabels();
}

function updateRangeLabels() {
  document.getElementById("lbl-km").textContent = `${profile.km} km`;
  document.getElementById("lbl-kwh").textContent = `${profile.kwh} kWh`;
  document.getElementById("lbl-solar").textContent = `${profile.solarPct}%`;
  document.getElementById("lbl-waste").textContent = `${profile.wastePct}%`;
  document.getElementById("lbl-deliveries").textContent = `${profile.deliveries}`;
  document.getElementById("lbl-ac").textContent = `${profile.acHours} hrs`;
}

function renderDashboard() {
  latestMetrics = computeFootprint(profile);
  latestRecs = generateRecommendations(profile);
  const validIds = new Set(latestRecs.map((r) => r.id));
  adoptedIds = new Set([...adoptedIds].filter((id) => validIds.has(id)));

  const top3Ids = latestRecs.slice(0, 3).map((r) => r.id);
  const top3Sim = simulateAdoptedPlan(profile, top3Ids);
  const totalSavedCo2 = top3Sim.savedKgYr;
  const totalSavedRs = top3Sim.savedRsYr;

  document.getElementById("kpi-monthly").textContent = `${latestMetrics.totalMonthly} kg`;
  document.getElementById("kpi-annual").textContent = `${latestMetrics.totalAnnualTonnes} tonnes CO₂e / year`;
  document.getElementById("kpi-score").textContent = `${latestMetrics.score} / 100`;

  const tierEl = document.getElementById("kpi-tier");
  if (latestMetrics.score >= 75) {
    tierEl.textContent = "Eco Champion (Low Impact)";
    tierEl.className = "kpi-pill tier-good";
  } else if (latestMetrics.score >= 45) {
    tierEl.textContent = "Moderate Impact — Improvable";
    tierEl.className = "kpi-pill tier-mid";
  } else {
    tierEl.textContent = "High Footprint Alert";
    tierEl.className = "kpi-pill tier-high";
  }

  const gapEl = document.getElementById("kpi-target-gap");
  gapEl.textContent = latestMetrics.gap > 0
    ? `+${latestMetrics.gap} kg/mo`
    : `${Math.abs(latestMetrics.gap)} kg below`;

  document.getElementById("kpi-savings").textContent = `${totalSavedCo2.toLocaleString("en-IN")} kg/yr`;
  document.getElementById("kpi-money-saved").textContent = `Est. ₹${totalSavedRs.toLocaleString("en-IN")} saved / year`;

  // AI Insight Banner
  const top = latestMetrics.topSector;
  const topAction = latestRecs[0];
  const insightEl = document.getElementById("ai-insight-box");
  if (topAction) {
    insightEl.innerHTML = `
      <strong>AI Hotspot Diagnosis:</strong> Your largest emission source is <strong>${top.name}</strong> (${top.kg} kg CO&#8322;e/month, ${Math.round((top.kg / Math.max(1, latestMetrics.totalMonthly)) * 100)}% of total).
      Implementing your #1 AI recommendation &mdash; <strong>${topAction.title}</strong> &mdash; saves ~<strong>${topAction.co2Yr} kg CO&#8322;e/yr</strong> and ~<strong>₹${topAction.rsYr.toLocaleString("en-IN")}/yr</strong>.
    `;
  } else {
    insightEl.innerHTML = `
      <strong>AI Hotspot Diagnosis:</strong> Your footprint is already minimal (<strong>${latestMetrics.totalMonthly} kg CO&#8322;e/month</strong>), led by <strong>${top.name}</strong>.
    `;
  }

  // Sector Bars
  const maxSector = Math.max(...latestMetrics.sectors.map((s) => s.kg), 1);
  document.getElementById("sector-bars").innerHTML = latestMetrics.sectors
    .map((s) => {
      const pct = Math.round((s.kg / maxSector) * 100);
      return `
        <div>
          <div class="bar-item-head">
            <span>${s.name}</span>
            <span>${s.kg} kg/mo</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${pct}%; background:${s.color};"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const activeSim = adoptedIds.size > 0 ? simulateAdoptedPlan(profile, adoptedIds) : top3Sim;
  renderTrajectorySvg(latestMetrics.totalMonthlyExact, activeSim.savedKgYr / 12);
  renderActionCards();
  renderAdvisorContext();
}

function renderTrajectorySvg(monthlyBase, monthlySavedPotential) {
  const months = ["M1", "M2", "M3", "M4", "M5", "M6"];
  const baseline = months.map((_, i) => Math.round(monthlyBase * (1 + i * 0.01)));
  const aiPlan = months.map((_, i) => Math.max(0, Math.round(monthlyBase - monthlySavedPotential * ((i + 1) / 6))));

  const maxVal = Math.max(...baseline, 240) * 1.16;
  const w = 440, h = 205, padL = 38, padR = 16, padT = 24, padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const x = (i) => padL + (i * plotW) / (months.length - 1);
  const y = (val) => padT + plotH - (val / maxVal) * plotH;

  const basePoints = baseline.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const aiPoints = aiPlan.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const aiArea = `${x(0)},${h - padB} ${aiPoints} ${x(months.length - 1)},${h - padB}`;
  const targetY = y(ECOPULSE_MONTHLY_BENCHMARK_KG);
  const midY = y(maxVal * 0.5);

  document.getElementById("trajectory-chart").innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Illustrative 6-month baseline versus AI reduction trajectory">
      <defs>
        <linearGradient id="ecoAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#10b981" stop-opacity="0.22" />
          <stop offset="100%" stop-color="#10b981" stop-opacity="0.02" />
        </linearGradient>
      </defs>

      <!-- Top Legend & Y-Axis Unit -->
      <text x="${padL - 4}" y="13" text-anchor="end" font-size="8.2" fill="#52635d" font-weight="600">kg/mo</text>
      <circle cx="${padL + 6}" cy="10" r="3.5" fill="#94a3b8" />
      <text x="${padL + 14}" y="13" font-size="9.2" fill="#52635d" font-weight="600">Baseline (+1%/mo)</text>
      <circle cx="${padL + 114}" cy="10" r="3.5" fill="#14452f" />
      <text x="${padL + 122}" y="13" font-size="9.2" fill="#14452f" font-weight="700">With EcoPulse Plan</text>

      <!-- Subtle grid & axes -->
      <line x1="${padL}" y1="${midY}" x2="${w - padR}" y2="${midY}" stroke="#eef4f1" stroke-width="1" />
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${h - padB}" stroke="#cbd5e1" stroke-width="1" />
      <line x1="${padL}" y1="${h - padB}" x2="${w - padR}" y2="${h - padB}" stroke="#cbd5e1" stroke-width="1" />
      <line x1="${padL}" y1="${targetY}" x2="${w - padR}" y2="${targetY}" stroke="#10b981" stroke-dasharray="4 4" stroke-width="1.3" />
      <text x="${w - padR}" y="${targetY - 4}" text-anchor="end" font-size="8.8" fill="#059669" font-weight="700">EcoPulse Benchmark (180 kg)</text>

      <polygon points="${aiArea}" fill="url(#ecoAreaGrad)" />
      <polyline fill="none" stroke="#94a3b8" stroke-width="2.2" stroke-linecap="round" points="${basePoints}" />
      <polyline fill="none" stroke="#14452f" stroke-width="2.8" stroke-linecap="round" points="${aiPoints}" />

      ${baseline.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="3.2" fill="#94a3b8" stroke="#ffffff" stroke-width="1" />`).join("")}
      ${aiPlan.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="#14452f" stroke="#ffffff" stroke-width="1.3" />`).join("")}
      ${months.map((m, i) => `<text x="${x(i)}" y="${h - 8}" text-anchor="middle" font-size="10" fill="#52635d" font-weight="600">${m}</text>`).join("")}
      <text x="${padL - 5}" y="${padT + 8}" text-anchor="end" font-size="9" fill="#52635d">${Math.round(maxVal)}</text>
      <text x="${padL - 5}" y="${h - padB}" text-anchor="end" font-size="9" fill="#52635d">0</text>
    </svg>
  `;
}

function renderActionCards() {
  const container = document.getElementById("action-cards");
  container.innerHTML = latestRecs
    .map((r) => {
      const checked = adoptedIds.has(r.id);
      return `
        <div class="action-card${checked ? " adopted" : ""}">
          <div>
            <div class="action-top">
              <span class="impact-tag">${r.effort}</span>
              <strong>Save ${r.co2Yr.toLocaleString("en-IN")} kg CO&#8322;e/yr</strong>
            </div>
            <h4 style="margin-top:8px;">${r.title}</h4>
            <p style="margin-top:4px;">${r.desc}</p>
          </div>
          <div class="action-foot">
            <span>Est. savings: <strong>₹${r.rsYr.toLocaleString("en-IN")}/yr</strong></span>
            <label class="toggle-label">
              <input type="checkbox" class="action-toggle" data-id="${r.id}" ${checked ? "checked" : ""} />
              ${checked ? "Adopted" : "Adopt Plan"}
            </label>
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll(".action-toggle").forEach((cb) => {
    cb.addEventListener("change", () => {
      if (cb.checked) adoptedIds.add(cb.dataset.id);
      else adoptedIds.delete(cb.dataset.id);
      renderActionCards();
      updateAdoptedSummary();
    });
  });

  updateAdoptedSummary();
}

function updateAdoptedSummary() {
  const sim = simulateAdoptedPlan(profile, adoptedIds);
  document.getElementById("adopted-co2").textContent = `${sim.savedKgYr.toLocaleString("en-IN")} kg CO₂e/yr`;
  document.getElementById("adopted-score").textContent = `${sim.projectedScore} / 100`;
  if (latestMetrics) {
    const fallbackTop3 = simulateAdoptedPlan(profile, latestRecs.slice(0, 3).map((r) => r.id));
    const activeSim = adoptedIds.size > 0 ? sim : fallbackTop3;
    renderTrajectorySvg(latestMetrics.totalMonthlyExact, activeSim.savedKgYr / 12);
  }
}

function renderAdvisorContext() {
  document.getElementById("advisor-ctx-box").innerHTML = `
    <div class="ctx-row"><span>Monthly Footprint</span><strong>${latestMetrics.totalMonthly} kg CO&#8322;e</strong></div>
    <div class="ctx-row"><span>Sustainability Score</span><strong>${latestMetrics.score} / 100</strong></div>
    <div class="ctx-row"><span>Top Hotspot</span><strong>${latestMetrics.topSector.name}</strong></div>
    <div class="ctx-row"><span>Commute</span><strong>${latestMetrics.transportLabel} (${profile.km} km)</strong></div>
    <div class="ctx-row"><span>Solar Share</span><strong>${profile.solarPct}%</strong></div>
  `;
}

// Chat Advisor Functions
const chatFeed = document.getElementById("chat-feed");

function appendChat({ sender, text, html, intentId, confidence, isFallback = false }) {
  const wrap = document.createElement("div");
  wrap.className = `msg ${sender}${isFallback ? " fallback" : ""}`;

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  if (sender === "user") {
    bubble.textContent = text || "";
  } else {
    bubble.innerHTML = html || "";
  }

  const meta = document.createElement("div");
  meta.className = "msg-meta";
  const ts = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const timeSpan = document.createElement("span");
  timeSpan.textContent = ts;
  meta.appendChild(timeSpan);
  if (sender === "bot" && intentId) {
    const tagSpan = document.createElement("span");
    tagSpan.className = `tag-intent${isFallback ? " fallback" : ""}`;
    tagSpan.textContent = `${intentId} (${Math.round(confidence * 100)}%)`;
    meta.appendChild(tagSpan);
  }

  wrap.appendChild(bubble);
  wrap.appendChild(meta);
  chatFeed.appendChild(wrap);
  chatFeed.scrollTop = chatFeed.scrollHeight;
}

function resetAdvisorChat() {
  chatFeed.innerHTML = "";
  appendChat({
    sender: "bot",
    intentId: "welcome",
    confidence: 1,
    html: `
      <strong>Welcome to EcoPulse Climate Advisor (SDG 13)!</strong><br />
      I read your live Dashboard profile and provide quantified carbon-reduction advice. Ask me to <em>"Analyze my footprint"</em>, explore <em>"Solar &amp; home energy"</em>, or click a quick prompt below.
    `
  });
  document.getElementById("nlp-intent").textContent = "welcome";
  document.getElementById("nlp-conf").textContent = "100%";
  document.getElementById("nlp-kw").textContent = "init";
}

function sendAdvisorQuery(text) {
  const q = text.trim();
  if (!q) return;
  appendChat({ sender: "user", text: q });

  const res = askClimateAdvisor(q, profile, latestMetrics, latestRecs);
  appendChat({
    sender: "bot",
    intentId: res.intentId,
    confidence: res.confidence,
    isFallback: res.isFallback,
    html: res.html
  });

  document.getElementById("nlp-intent").textContent = res.intentId;
  document.getElementById("nlp-conf").textContent = `${Math.round(res.confidence * 100)}%`;
  document.getElementById("nlp-kw").textContent = res.keywords.length ? res.keywords.join(", ") : "no_match";
}

// Event Wiring
[inpTransport, inpKm, inpKwh, inpSolar, inpDiet, inpWaste, inpDeliveries, inpAc].forEach((el) => {
  el.addEventListener("input", () => {
    readProfileFromInputs();
    renderDashboard();
  });
});

document.querySelectorAll(".preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".preset-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    profile = { ...PRESETS[btn.dataset.preset] };
    adoptedIds.clear();
    syncInputsFromProfile();
    renderDashboard();
  });
});

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const act = b.dataset.tab === target;
      b.classList.toggle("active", act);
      b.setAttribute("aria-selected", String(act));
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `tab-${target}`);
    });
  });
});

document.getElementById("advisor-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const inp = document.getElementById("advisor-input");
  const val = inp.value;
  inp.value = "";
  sendAdvisorQuery(val);
});

document.querySelectorAll(".prompt-chip").forEach((btn) => {
  btn.addEventListener("click", () => sendAdvisorQuery(btn.dataset.q));
});

document.getElementById("btn-reset-chat").addEventListener("click", resetAdvisorChat);
document.getElementById("btn-demo-chat").addEventListener("click", () => {
  resetAdvisorChat();
  [
    "Analyze my current carbon footprint",
    "How can I reduce transport emissions?",
    "Can you solve my calculus homework?"
  ].forEach((q, idx) => setTimeout(() => sendAdvisorQuery(q), (idx + 1) * 160));
});

// Initialize
syncInputsFromProfile();
renderDashboard();
resetAdvisorChat();
