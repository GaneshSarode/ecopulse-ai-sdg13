# EcoPulse AI — SDG 13: Climate Action (AI Carbon Footprint Analyzer & Advisor)

**Live Demo:** https://ecopulse-ai-sdg13.vercel.app  
**Author:** Ganesh Ashok Sarode  
**UN Sustainable Development Goal:** Goal 13 — Climate Action

## Overview
**EcoPulse AI** is an interactive AI-powered sustainability web prototype built for the Artificial Intelligence Capstone Project. It helps households, commuters, and students measure their monthly & annual carbon footprint (`kg CO₂e`), identify their top emission hotspot, simulate 6-month reductions, adopt personalized cost-saving actions, and chat with a context-aware Climate Advisor.

## Key Features
1. **Interactive Footprint Dashboard & Simulator:** Real-time emission scoring across Transport, Home Energy & Cooling, Diet, and Waste/Deliveries with quick lifestyle presets (`Urban Commuter`, `Campus Student`, `Eco-Conscious`) and a 6-month SVG reduction trajectory chart.
2. **Context-Aware AI Climate Advisor:** Rule-based + fuzzy NLP assistant (`ai-engine.js`) that inspects the user's live Dashboard values to calculate personalized CO₂e and ₹ savings, plus fallback handling for unrecognized queries.
3. **Personalized Action Plan & Resource Hub:** Dynamically ranks top reduction actions by annual kg CO₂e and ₹ savings, allows toggling adopted actions to preview score improvements, and links to official SDG 13 and clean energy portals.
4. **SDG 13 Methodology View:** Documents emission factors (CEA v22.0 FY 2025–26: `0.675 kg CO₂/kWh`), calculation assumptions, and the illustrative EcoPulse `180 kg/month` (`2.16 t/yr`) benchmark.

## Technology Stack
- **Frontend:** HTML5, CSS3 (Responsive Grid/Flexbox + Custom SVG Visualization)
- **AI & Logic Layer:** Vanilla JavaScript (`ai-engine.js`) — Multi-factor emission scoring, marginal abatement ranker, rule-based + Levenshtein fuzzy NLP advisor
- **Deployment:** Vercel Static Production Hosting

## Project Structure
```text
capstone-sdg13-ecopulse-ai/
├── index.html          # Main 4-tab application shell
├── styles.css          # SDG 13 themed responsive UI stylesheet
├── ai-engine.js        # Carbon emission model, recommender & NLP advisor
├── app.js              # Dashboard state, SVG trajectory chart & chat wiring
├── README.md           # Project documentation
└── .gitignore          # Git ignore rules
```

## Running Locally
Open `index.html` directly in any modern browser, or serve the folder with any static server:
```bash
npx serve .
```
