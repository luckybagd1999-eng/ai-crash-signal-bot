
"use strict";

/* =========================================
   AI CRASH SIGNAL BOT
   LUCKY JET - ARCHIVE GITHUB
   STATISTIQUES + NEMOTRON
========================================= */

const CONFIG = {
  API: "https://ai-crash-signal-bot.onrender.com",

  ARCHIVE_URL:
    "https://raw.githubusercontent.com/luckybagd1999-eng/ai-crash-signal-bot/main/data/lucky_jet_history.json",

  REFRESH_MS: 60000,
  MIN_COEFFICIENT: 1.50,
  MIN_ROUNDS: 40,
  MIN_HITS: 2,
  MIN_PREPARATION_SECONDS: 60,
  REQUEST_TIMEOUT: 30000,
  AI_TIMEOUT: 60000,

  WINDOWS: [
    10, 20, 30, 50, 100, 200, 500,
    1000, 2000, 5000
  ]
};

const $ = id => document.getElementById(id);

let analysing = false;
let nextEstimatedTime = null;
let lastRoundTimestamp = null;

/* =========================================
   AFFICHAGE IA
========================================= */

function createAIBox() {
  let box = $("aiReview");
  if (box) return box;

  box = document.createElement("div");
  box.id = "aiReview";
  box.style.cssText =
    "margin-top:12px;padding:14px;border:1px solid #444;" +
    "border-radius:10px;background:#151515;color:#fff;" +
    "font-size:14px;line-height:1.5;";

  const anchor = $("adaptationDetails");

  if (anchor && anchor.parentNode) {
    anchor.insertAdjacentElement("afterend", box);
  } else {
    document.body.appendChild(box);
  }

  return box;
}

function displayAIReview(result) {
  const box = createAIBox();

  const colors = {
    "VALIDÉ": "#16c784",
    "À_SURVEILLER": "#f0a52b",
    "REJETÉ": "#e05252"
  };

  const decision = result.decision || "INCONNU";

  box.innerHTML = "";

  const title = document.createElement("div");
  title.textContent = "ANALYSE IA — NEMOTRON";
  title.style.fontWeight = "bold";
  box.appendChild(title);

  const verdict = document.createElement("div");
  verdict.textContent = decision.replace("_", " ");
  verdict.style.cssText =
    "font-size:19px;font-weight:bold;margin:8px 0;color:" +
    (colors[decision] || "#aaa");
  box.appendChild(verdict);

  [
    "Confiance d'analyse : " + (result.confidence ?? "Non précisée"),
    "Risque : " + (result.risk || "Non précisé"),
    "Avis : " + (result.reason || "Aucun avis")
  ].forEach(value => {
    const line = document.createElement("div");
    line.textContent = value;
    line.style.marginTop = "5px";
    box.appendChild(line);
  });

  if (result.summary) {
    const summary = document.createElement("div");
    summary.textContent = "Résumé : " + result.summary;
    summary.style.marginTop = "5px";
    box.appendChild(summary);
  }

  const note = document.createElement("div");
  note.textContent =
    "L'analyse repose sur les historiques et ne garantit pas le résultat d'une manche.";
  note.style.cssText =
    "margin-top:10px;font-size:11px;color:#aaa;";
  box.appendChild(note);
}

function displayAIError(message) {
  const box = createAIBox();
  box.textContent = "ANALYSE IA INDISPONIBLE — " + message;
  box.style.color = "#f0a52b";
}

/* =========================================
   OUTILS MATHÉMATIQUES
========================================= */

function median(values) {
  if (!values.length) return 0;

  const s = [...values].sort((a, b) => a - b);
  const n = s.length;

  return n % 2
    ? s[Math.floor(n / 2)]
    : (s[n / 2 - 1] + s[n / 2]) / 2;
}

function quantile(values, q) {
  if (!values.length) return 0;

  const s = [...values].sort((a, b) => a - b);
  const p = (s.length - 1) * q;
  const low = Math.floor(p);
  const high = Math.ceil(p);

  return s[low] + (s[high] - s[low]) * (p - low);
}

function average(values) {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function standardDeviation(values) {
  if (values.length < 2) return 0;

  const mean = average(values);

  return Math.sqrt(
    average(values.map(v => (v - mean) ** 2))
  );
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function formatMultiplier(value) {
  return Number(value).toFixed(2) + "x";
}

function setText(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
}

/* =========================================
   LECTURE DE L'ARCHIVE GITHUB
========================================= */

async function getHistory() {
  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    CONFIG.REQUEST_TIMEOUT
  );

  try {
    const response = await fetch(CONFIG.ARCHIVE_URL, {
      method: "GET",
      headers: { "Accept": "application/json" },
      cache: "no-store",
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(
        "Erreur de lecture archive : HTTP " + response.status
      );
    }

    const archive = await response.json();

    if (!Array.isArray(archive.rounds)) {
      throw new Error("Format de l'archive invalide.");
    }

    console.log(
      "Archive GitHub chargée :",
      archive.rounds.length,
      "manches"
    );

    return archive;

  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Délai de lecture de l'archive dépassé.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/* =========================================
   NORMALISATION
========================================= */

function normalizeRounds(data) {
  const unique = new Map();

  for (const round of data.rounds) {
    const multiplierValue =
      round.multiplier ??
      round.coefficient ??
      round.crash_point ??
      round.crashPoint ??
      round.result ??
      round.value;

    const multiplier = Number(multiplierValue);

    if (!Number.isFinite(multiplier) || multiplier < 1) {
      continue;
    }

    const rawTimestamp =
      round.timestamp ??
      round.created_at ??
      round.createdAt ??
      round.date ??
      round.time;

    let timestamp = null;

    if (typeof rawTimestamp === "number") {
      timestamp = rawTimestamp;

      if (timestamp < 100000000000) {
        timestamp *= 1000;
      }
    } else if (rawTimestamp) {
      const parsed = Date.parse(rawTimestamp);

      if (Number.isFinite(parsed)) {
        timestamp = parsed;
      }
    }

    const id = round.round_id
      ? String(round.round_id)
      : String(timestamp || "") + "-" + multiplier;

    if (!unique.has(id)) {
      unique.set(id, {
        multiplier,
        timestamp
      });
    }
  }

  return [...unique.values()].sort((a, b) => {
    if (a.timestamp && b.timestamp) {
      return a.timestamp - b.timestamp;
    }
    return 0;
  });
}

/* =========================================
   ANALYSE DU RÉGIME
========================================= */

function analyseRegime(rounds) {
  const values = rounds.map(r => r.multiplier);
  const recent = values.slice(-20);
  const previous = values.slice(-40, -20);

  if (recent.length < 20 || previous.length < 20) {
    return {
      state: "DONNÉES INSUFFISANTES",
      details: "Comparaison des périodes indisponible.",
      strongChange: false
    };
  }

  const recentMedian = median(recent);
  const previousMedian = median(previous);

  const recentRate =
    recent.filter(v => v >= CONFIG.MIN_COEFFICIENT).length /
    recent.length;

  const previousRate =
    previous.filter(v => v >= CONFIG.MIN_COEFFICIENT).length /
    previous.length;

  const recentVolatility = standardDeviation(recent);
  const previousVolatility = standardDeviation(previous);

  const medianChange = Math.abs(
    recentMedian - previousMedian
  );

  const frequencyChange = Math.abs(
    recentRate - previousRate
  );

  const volatilityRatio = previousVolatility > 0
    ? recentVolatility / previousVolatility
    : 1;

  const strongChange =
    medianChange >= 0.75 ||
    frequencyChange >= 0.30 ||
    volatilityRatio >= 2.20 ||
    volatilityRatio <= 0.45;

  const moderateChange =
    medianChange >= 0.35 ||
    frequencyChange >= 0.20 ||
    volatilityRatio >= 1.60 ||
    volatilityRatio <= 0.65;

  let state = "STABLE";
  let details = "Distribution historique relativement stable.";

  if (strongChange) {
    state = "CHANGEMENT IMPORTANT";
    details =
      "Variation importante détectée. Analyse récente prioritaire.";
  } else if (moderateChange) {
    state = "CHANGEMENT DÉTECTÉ";
    details =
      "Variation statistique détectée. Fenêtres réévaluées.";
  }

  return {
    state,
    details,
    strongChange,
    recentRate,
    previousRate,
    medianChange,
    frequencyChange,
    volatilityRatio
  };
}

/* =========================================
   ÉVALUATION DES FENÊTRES
========================================= */

function evaluateWindow(rounds, size) {
  if (rounds.length < size) return null;

  const sample = rounds
    .slice(-size)
    .map(r => r.multiplier);

  const successful = sample.filter(
    value => value >= CONFIG.MIN_COEFFICIENT
  );

  if (successful.length < CONFIG.MIN_HITS) {
    return null;
  }

  const central = median(successful);
  const low = quantile(successful, 0.25);
  const high = quantile(successful, 0.75);

  const hitRate = successful.length / sample.length;
  const deviation = standardDeviation(successful);

  const relativeSpread = central > 0
    ? (high - low) / central
    : 1;

  const stabilityScore = clamp(
    100 - relativeSpread * 100,
    0,
    100
  );

  const frequencyScore = hitRate * 100;

  const sampleQuality =
    size >= 500 ? 100 :
    size >= 200 ? 95 :
    size >= 100 ? 90 :
    size >= 50 ? 85 :
    size >= 30 ? 75 :
    size >= 20 ? 65 : 55;

  const score = Math.round(
    frequencyScore * 0.45 +
    stabilityScore * 0.40 +
    sampleQuality * 0.15
  );

  return {
    size,
    central,
    low,
    high,
    hitRate,
    successfulCount: successful.length,
    deviation,
    stabilityScore,
    score
  };
}

/* =========================================
   MOTEUR STATISTIQUE ADAPTATIF
========================================= */

function adaptiveAnalysis(rounds) {
  const regime = analyseRegime(rounds);

  const evaluations = CONFIG.WINDOWS
    .map(size => evaluateWindow(rounds, size))
    .filter(Boolean);

  if (!evaluations.length) {
    return {
      valid: false,
      regime,
      reason:
        "Aucune fenêtre ne contient suffisamment de manches ayant atteint " +
        formatMultiplier(CONFIG.MIN_COEFFICIENT) + "."
    };
  }

  evaluations.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return b.size - a.size;
  });

  const best = evaluations[0];

  let light = "RED";
  let lightLabel = "ROUGE — INSTABILITÉ STATISTIQUE";

  if (best.score >= 75 && !regime.strongChange) {
    light = "GREEN";
    lightLabel = "VERT — STABILITÉ HISTORIQUE";
  } else if (best.score >= 50 && !regime.strongChange) {
    light = "ORANGE";
    lightLabel = "ORANGE — STABILITÉ MODÉRÉE";
  }

  return {
    valid: true,
    central: best.central,
    low: best.low,
    high: best.high,
    score: best.score,
    hitRate: best.hitRate,
    successfulCount: best.successfulCount,
    windowSize: best.size,
    light,
    lightLabel,
    regime,
    evaluations
  };
}

/* =========================================
   ANALYSE IA NEMOTRON
========================================= */

async function requestAIReview(stats, rounds) {
  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    CONFIG.AI_TIMEOUT
  );

  const payload = {
    stats: {
      central: stats.central,
      low: stats.low,
      high: stats.high,
      score: stats.score,
      hitRate: stats.hitRate,
      successfulCount: stats.successfulCount,
      windowSize: stats.windowSize,
      stabilityScore:
        stats.evaluations.find(
          e => e.size === stats.windowSize
        )?.stabilityScore ?? null
    },

    regime: stats.regime,

    rounds: rounds.slice(-30).map(round => ({
      multiplier: round.multiplier,
      timestamp: round.timestamp
    }))
  };

  try {
    const response = await fetch(
      CONFIG.API + "/api/ai-analysis",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify(payload),
        cache: "no-store",
        signal: controller.signal
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(
        result.error || "Erreur IA HTTP " + response.status
      );
    }

    const allowed = [
      "VALIDÉ",
      "À_SURVEILLER",
      "REJETÉ"
    ];

    if (!allowed.includes(result.decision)) {
      throw new Error("Décision IA invalide.");
    }

    result.coefficient = stats.central;

    if (stats.central < CONFIG.MIN_COEFFICIENT) {
      result.decision = "REJETÉ";
    }

    return result;

  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Délai de réponse de Nemotron dépassé.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/* =========================================
   FEUX LUMINEUX
========================================= */

function updateTrafficLight(light, label) {
  ["lightGreen", "lightOrange", "lightRed"].forEach(id => {
    const el = $(id);
    if (el) el.classList.remove("active");
  });

  const mapping = {
    GREEN: "lightGreen",
    ORANGE: "lightOrange",
    RED: "lightRed"
  };

  if (mapping[light]) {
    const selected = $(mapping[light]);
    if (selected) selected.classList.add("active");
  }

  setText("lightLabel", label);
}

/* =========================================
   ESTIMATION HORAIRE
========================================= */

function analyseTime(rounds) {
  const timedRounds = rounds.filter(
    r => Number.isFinite(r.timestamp)
  );

  if (timedRounds.length < 6) return null;

  const intervals = [];

  for (let i = 1; i < timedRounds.length; i++) {
    const seconds = (
      timedRounds[i].timestamp -
      timedRounds[i - 1].timestamp
    ) / 1000;

    if (seconds >= 1 && seconds <= 600) {
      intervals.push(seconds);
    }
  }

  if (intervals.length < 5) return null;

  const typicalInterval = median(intervals.slice(-20));
  const latest = timedRounds[timedRounds.length - 1].timestamp;

  return {
    latestTimestamp: latest,
    time: Math.max(
      latest + typicalInterval * 1000,
      Date.now() + CONFIG.MIN_PREPARATION_SECONDS * 1000
    )
  };
}

/* =========================================
   AFFICHAGE SANS SIGNAL
========================================= */

function displayNoSignal(reason) {
  nextEstimatedTime = null;
  lastRoundTimestamp = null;

  setText("coefficient", "AUCUN SIGNAL");
  setText("range", "--");
  setText("estimatedTime", "--:--:--");
  setText("countdown", "--:--:--");
  setText("signalStatus", reason);

  updateTrafficLight("NONE", "AUCUN CANDIDAT");
}

/* =========================================
   AFFICHAGE DU SIGNAL
========================================= */

function displaySignal(stats, timing, totalRounds) {
  setText("coefficient", formatMultiplier(stats.central));

  setText(
    "range",
    formatMultiplier(stats.low) +
    " – " +
    formatMultiplier(stats.high)
  );

  setText(
    "signalStatus",
    "Analyse de " + stats.successfulCount +
    " manches ≥ " + formatMultiplier(CONFIG.MIN_COEFFICIENT) +
    " · Fenêtre " + stats.windowSize +
    " · Archive : " + totalRounds
  );

  updateTrafficLight(stats.light, stats.lightLabel);

  if (timing) {
    if (
      lastRoundTimestamp === timing.latestTimestamp &&
      nextEstimatedTime &&
      nextEstimatedTime > Date.now()
    ) {
      timing.time = nextEstimatedTime;
    }

    nextEstimatedTime = timing.time;
    lastRoundTimestamp = timing.latestTimestamp;

    updateCountdown();

  } else {
    nextEstimatedTime = null;
    lastRoundTimestamp = null;

    setText("estimatedTime", "--:--:--");
    setText("countdown", "--:--:--");
  }
}

/* =========================================
   ADAPTATION
========================================= */

function displayAdaptation(stats, totalRounds) {
  setText("adaptationStatus", stats.regime.state);

  let details =
    stats.regime.details +
    " Historique total : " + totalRounds + " manches.";

  if (stats.valid) {
    details +=
      " Fenêtre retenue : " + stats.windowSize +
      " manches. Score descriptif : " +
      stats.score + "/100.";
  } else {
    details += " " + stats.reason;
  }

  setText("adaptationDetails", details);
}

/* =========================================
   COMPTE À REBOURS
========================================= */

function updateCountdown() {
  if (!nextEstimatedTime) return;

  const remaining = Math.max(
    0,
    Math.floor((nextEstimatedTime - Date.now()) / 1000)
  );

  const h = Math.floor(remaining / 3600);
  const m = Math.floor((remaining % 3600) / 60);
  const s = remaining % 60;

  const countdown = [h, m, s]
    .map(v => String(v).padStart(2, "0"))
    .join(":");

  const time = new Date(nextEstimatedTime)
    .toLocaleTimeString("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    });

  setText("estimatedTime", time);

  setText(
    "countdown",
    remaining === 0 ? "ÉCHÉANCE" : countdown
  );
}

/* =========================================
   ANALYSE PRINCIPALE
========================================= */

async function runAnalysis() {
  if (analysing) return;

  analysing = true;

  try {
    setText("signalStatus", "LECTURE DE L'ARCHIVE GITHUB...");
    setText("adaptationStatus", "ANALYSE STATISTIQUE");

    const aiBox = createAIBox();
    aiBox.textContent = "Chargement de l'historique...";

    const data = await getHistory();
    const rounds = normalizeRounds(data);

    console.log("Total manches archivées :", rounds.length);

    if (rounds.length < CONFIG.MIN_ROUNDS) {
      displayNoSignal(
        "Historique insuffisant : " +
        rounds.length + "/" + CONFIG.MIN_ROUNDS + " manches."
      );

      setText("adaptationStatus", "DONNÉES INSUFFISANTES");
      setText(
        "adaptationDetails",
        "Archive GitHub : " + rounds.length + " manches."
      );

      aiBox.textContent =
        "Analyse IA non effectuée : historique insuffisant.";

      return;
    }

    const stats = adaptiveAnalysis(rounds);

    displayAdaptation(stats, rounds.length);

    if (!stats.valid) {
      displayNoSignal(stats.reason);
      aiBox.textContent =
        "Analyse IA non effectuée : aucun candidat statistique.";
      return;
    }

    setText("signalStatus", "ÉVALUATION PAR NEMOTRON...");
    setText("adaptationStatus", "VALIDATION IA EN COURS");

    const aiResult = await requestAIReview(stats, rounds);

    displayAIReview(aiResult);

    console.log("Décision Nemotron :", aiResult);

    if (aiResult.decision === "REJETÉ") {
      displayNoSignal("CANDIDAT REJETÉ PAR NEMOTRON");

      setText(
        "adaptationStatus",
        "CANDIDAT REJETÉ PAR L'IA"
      );

      return;
    }

    const timing = analyseTime(rounds);

    displaySignal(stats, timing, rounds.length);

    if (aiResult.decision === "À_SURVEILLER") {
      setText(
        "signalStatus",
        "À SURVEILLER — CANDIDAT NON VALIDÉ · " +
        formatMultiplier(stats.central)
      );

      setText(
        "adaptationStatus",
        "SURVEILLANCE RECOMMANDÉE"
      );

    } else {
      setText(
        "adaptationStatus",
        "CANDIDAT VALIDÉ PAR NEMOTRON"
      );
    }

    console.log("AI CRASH FINAL ANALYSIS", {
      totalManches: rounds.length,
      coefficientCentral: stats.central,
      fourchette: [stats.low, stats.high],
      scoreDescriptif: stats.score,
      feu: stats.light,
      fenetre: stats.windowSize,
      seuilMinimum: CONFIG.MIN_COEFFICIENT,
      manchesAtteignantSeuil: stats.successfulCount,
      tauxHistorique: stats.hitRate,
      decisionIA: aiResult.decision
    });

  } catch (error) {
    console.error("AI CRASH BOT :", error);

    displayNoSignal("ERREUR : " + error.message);
    displayAIError(error.message);

    setText("adaptationStatus", "ERREUR");
    setText("adaptationDetails", error.message);

  } finally {
    analysing = false;
  }
}

/* =========================================
   INITIALISATION
========================================= */

function initialize() {
  console.log("AI CRASH ADAPTIVE INTELLIGENCE démarré.");
  console.log("Source : archive GitHub");
  console.log("Seuil minimum :", CONFIG.MIN_COEFFICIENT);
  console.log("Fenêtres :", CONFIG.WINDOWS);

  runAnalysis();

  setInterval(updateCountdown, 1000);
  setInterval(runAnalysis, CONFIG.REFRESH_MS);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initialize);
} else {
  initialize();
}
