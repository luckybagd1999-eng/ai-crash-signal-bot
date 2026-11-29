
"use strict";

/* AI CRASH SIGNAL BOT - LUCKY JET
   Archive GitHub + historique Render + Live.
   Détection des doublons par ID et par horodatage/coefficient.
*/

const CONFIG = {
  ARCHIVE_URL: "./data/lucky_jet_history.json",
  RENDER_BASE: "https://ai-crash-signal-bot.onrender.com",
  HISTORY_URL: "/api/history",
  LIVE_URL: "/api/live",

  REFRESH_MS: 60000,
  REQUEST_TIMEOUT: 90000,

  MIN_COEFFICIENT: 1.50,
  MIN_ROUNDS: 40,
  MIN_HITS: 2,
  MIN_PREPARATION_SECONDS: 60,

  // Tolérance pour comparer deux manches sans ID identique.
  DUPLICATE_TIME_TOLERANCE_MS: 1000,
  DUPLICATE_MULTIPLIER_TOLERANCE: 0.01,

  WINDOWS: [10, 20, 30, 50, 100, 200, 500, 1000, 2000, 5000]
};

const $ = id => document.getElementById(id);

let analysing = false;
let nextEstimatedTime = null;
let lastRoundTimestamp = null;

function setText(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function average(values) {
  return values.length
    ? values.reduce((a, b) => a + b, 0) / values.length
    : 0;
}

function median(values) {
  if (!values.length) return 0;

  const a = [...values].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);

  return a.length % 2
    ? a[m]
    : (a[m - 1] + a[m]) / 2;
}

function quantile(values, q) {
  if (!values.length) return 0;

  const a = [...values].sort((x, y) => x - y);
  const p = (a.length - 1) * q;
  const lo = Math.floor(p);
  const hi = Math.ceil(p);

  return a[lo] + (a[hi] - a[lo]) * (p - lo);
}

function standardDeviation(values) {
  if (values.length < 2) return 0;

  const m = average(values);

  return Math.sqrt(
    average(values.map(v => (v - m) ** 2))
  );
}

function formatMultiplier(value) {
  return Number(value).toFixed(2) + "x";
}

function parseTimestamp(value) {
  if (typeof value === "number") {
    return value < 100000000000 ? value * 1000 : value;
  }

  if (value) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

/* NORMALISATION */

function normalizeRounds(input) {
  const source = Array.isArray(input) ? input : [];
  const map = new Map();

  source.forEach((round, index) => {
    if (!round || typeof round !== "object") return;

    const multiplier = Number(
      round.multiplier ??
      round.coefficient ??
      round.crash_point ??
      round.crashPoint ??
      round.result ??
      round.value
    );

    if (!Number.isFinite(multiplier) || multiplier < 1) return;

    const timestamp = parseTimestamp(
      round.timestamp ??
      round.created_at ??
      round.createdAt ??
      round.date ??
      round.time
    );

    const id =
      round.round_id ??
      round.roundId ??
      round.id ??
      (
        timestamp !== null
          ? `${timestamp}-${multiplier}`
          : `unknown-${index}-${multiplier}`
      );

    const item = {
      id: String(id),
      multiplier,
      timestamp
    };

    const previous = map.get(item.id);

    if (
      !previous ||
      (previous.timestamp === null && item.timestamp !== null)
    ) {
      map.set(item.id, item);
    }
  });

  return [...map.values()].sort((a, b) => {
    if (a.timestamp === null) return -1;
    if (b.timestamp === null) return 1;
    return a.timestamp - b.timestamp;
  });
}

/* REQUÊTE HTTP */

async function fetchJSON(url) {
  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    CONFIG.REQUEST_TIMEOUT
  );

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    return await response.json();

  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Délai dépassé après 90 secondes");
    }

    throw error;

  } finally {
    clearTimeout(timeout);
  }
}

/* ARCHIVE */

async function getArchive() {
  const url = `${CONFIG.ARCHIVE_URL}?nocache=${Date.now()}`;
  const data = await fetchJSON(url);

  if (!data || !Array.isArray(data.rounds)) {
    throw new Error("Format de l'archive invalide");
  }

  return data;
}

/* HISTORIQUE RENDER */

async function getApiHistory() {
  const url =
    `${CONFIG.RENDER_BASE}${CONFIG.HISTORY_URL}` +
    "?game=lucky_jet&limit=100";

  const data = await fetchJSON(url);

  if (!data || !Array.isArray(data.rounds)) {
    throw new Error("Réponse historique Render invalide");
  }

  return data;
}

/* LIVE RENDER */

async function getLive() {
  const data = await fetchJSON(
    `${CONFIG.RENDER_BASE}${CONFIG.LIVE_URL}`
  );

  if (!data || !Array.isArray(data.games)) {
    throw new Error("Réponse Live Render invalide");
  }

  const game = data.games.find(
    g => String(g.game_id).toLowerCase() === "lucky_jet"
  );

  if (!game) {
    throw new Error("Lucky Jet absent de la réponse Live");
  }

  return game;
}

/* DÉTECTION DES DOUBLONS */

function isSameRound(a, b) {
  // Première vérification : identifiant identique.
  if (a.id && b.id && a.id === b.id) {
    return true;
  }

  // Deuxième vérification : même coefficient et horodatage proche.
  if (
    Number.isFinite(a.timestamp) &&
    Number.isFinite(b.timestamp)
  ) {
    const timeDifference = Math.abs(
      a.timestamp - b.timestamp
    );

    const multiplierDifference = Math.abs(
      a.multiplier - b.multiplier
    );

    return (
      timeDifference <= CONFIG.DUPLICATE_TIME_TOLERANCE_MS &&
      multiplierDifference <= CONFIG.DUPLICATE_MULTIPLIER_TOLERANCE
    );
  }

  return false;
}

/* FUSION DES TROIS SOURCES */

function mergeRounds(archiveRounds, apiRounds, liveRounds) {
  const unique = [];
  let duplicates = 0;

  const sources = [
    archiveRounds,
    apiRounds,
    liveRounds
  ];

  sources.forEach(group => {
    group.forEach(round => {
      const existing = unique.find(
        item => isSameRound(item, round)
      );

      if (existing) {
        duplicates++;

        // Conserver l'horodatage le plus précis.
        if (
          existing.timestamp === null &&
          round.timestamp !== null
        ) {
          existing.timestamp = round.timestamp;
        }

      } else {
        unique.push({ ...round });
      }
    });
  });

  unique.sort((a, b) => {
    if (a.timestamp === null) return -1;
    if (b.timestamp === null) return 1;
    return a.timestamp - b.timestamp;
  });

  return {
    rounds: unique,
    duplicates
  };
}

/* ANALYSE DU RÉGIME */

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

  const medianChange =
    Math.abs(recentMedian - previousMedian);

  const frequencyChange =
    Math.abs(recentRate - previousRate);

  const volatilityRatio =
    previousVolatility > 0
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

  return {
    state: strongChange
      ? "CHANGEMENT IMPORTANT"
      : moderateChange
        ? "CHANGEMENT DÉTECTÉ"
        : "STABLE",

    details: strongChange
      ? "Variation importante détectée. Analyse récente prioritaire."
      : moderateChange
        ? "Variation statistique détectée. Fenêtres réévaluées."
        : "Distribution historique relativement stable.",

    strongChange
  };
}

/* ÉVALUATION DES FENÊTRES */

function evaluateWindow(rounds, size) {
  if (rounds.length < size) return null;

  const sample = rounds
    .slice(-size)
    .map(r => r.multiplier);

  const successful = sample.filter(
    v => v >= CONFIG.MIN_COEFFICIENT
  );

  if (successful.length < CONFIG.MIN_HITS) return null;

  const central = median(successful);
  const low = quantile(successful, 0.25);
  const high = quantile(successful, 0.75);

  const hitRate = successful.length / sample.length;

  const relativeSpread =
    central > 0 ? (high - low) / central : 1;

  const stabilityScore = clamp(
    100 - relativeSpread * 100,
    0,
    100
  );

  const sampleQuality =
    size >= 500 ? 100 :
    size >= 200 ? 95 :
    size >= 100 ? 90 :
    size >= 50 ? 85 :
    size >= 30 ? 75 :
    size >= 20 ? 65 :
    55;

  const score = Math.round(
    hitRate * 100 * 0.45 +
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
    score
  };
}

/* ANALYSE ADAPTATIVE */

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
        `Aucune fenêtre ne contient suffisamment de manches ≥ ` +
        `${formatMultiplier(CONFIG.MIN_COEFFICIENT)}.`
    };
  }

  evaluations.sort(
    (a, b) => b.score - a.score || b.size - a.size
  );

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
    successfulCount: best.successfulCount,
    windowSize: best.size,
    light,
    lightLabel,
    regime
  };
}

/* FEUX */

function updateTrafficLight(light, label) {
  ["lightGreen", "lightOrange", "lightRed"].forEach(id => {
    const el = $(id);
    if (el) el.classList.remove("active");
  });

  const ids = {
    GREEN: "lightGreen",
    ORANGE: "lightOrange",
    RED: "lightRed"
  };

  if (ids[light] && $(ids[light])) {
    $(ids[light]).classList.add("active");
  }

  setText("lightLabel", label);
}

/* ANALYSE DES INTERVALLES */

function analyseTime(rounds) {
  const timed = rounds.filter(
    r => Number.isFinite(r.timestamp)
  );

  if (timed.length < 6) return null;

  const intervals = [];

  for (let i = 1; i < timed.length; i++) {
    const seconds =
      (timed[i].timestamp - timed[i - 1].timestamp) / 1000;

    if (seconds >= 1 && seconds <= 600) {
      intervals.push(seconds);
    }
  }

  if (intervals.length < 5) return null;

  const latest = timed[timed.length - 1].timestamp;

  return {
    latestTimestamp: latest,
    time: Math.max(
      latest + median(intervals.slice(-20)) * 1000,
      Date.now() + CONFIG.MIN_PREPARATION_SECONDS * 1000
    )
  };
}

/* AUCUN SIGNAL */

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

/* AFFICHAGE DU SIGNAL */

function displaySignal(stats, timing, totalRounds, details) {
  setText("coefficient", formatMultiplier(stats.central));

  setText(
    "range",
    `${formatMultiplier(stats.low)} – ${formatMultiplier(stats.high)}`
  );

  setText(
    "signalStatus",
    `Analyse de ${stats.successfulCount} manches ≥ ` +
    `${formatMultiplier(CONFIG.MIN_COEFFICIENT)} · ` +
    `Fenêtre ${stats.windowSize} · Fusion : ${totalRounds} manches uniques`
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

  setText("adaptationStatus", stats.regime.state);

  setText(
    "adaptationDetails",
    `${stats.regime.details} ` +
    `Archive : ${details.archiveCount}. ` +
    `API récente : ${details.apiCount}. ` +
    `Doublons détectés : ${details.duplicates}. ` +
    `Fusion unique : ${totalRounds}. ` +
    `Live : ${details.liveStatus}. ` +
    `Fenêtre retenue : ${stats.windowSize}. ` +
    `Score descriptif : ${stats.score}/100.`
  );
}

/* COMPTE À REBOURS */

function updateCountdown() {
  if (!nextEstimatedTime) return;

  const remaining = Math.max(
    0,
    Math.floor((nextEstimatedTime - Date.now()) / 1000)
  );

  const h = Math.floor(remaining / 3600);
  const m = Math.floor((remaining % 3600) / 60);
  const s = remaining % 60;

  setText(
    "estimatedTime",
    new Date(nextEstimatedTime).toLocaleTimeString(
      "fr-FR",
      {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
      }
    )
  );

  setText(
    "countdown",
    remaining === 0
      ? "ÉCHÉANCE"
      : [h, m, s]
          .map(v => String(v).padStart(2, "0"))
          .join(":")
  );
}

/* ANALYSE PRINCIPALE */

async function runAnalysis() {
  if (analysing) return;

  analysing = true;

  try {
    setText("signalStatus", "LECTURE DE L'ARCHIVE GITHUB...");
    setText("adaptationStatus", "ANALYSE STATISTIQUE");
    setText("adaptationDetails", "Chargement de l'archive obligatoire...");

    // L'archive reste obligatoire.
    const archiveData = await getArchive();
    const archiveRounds = normalizeRounds(archiveData.rounds);

    // Historique et Live indépendants.
    const [historyResult, liveResult] =
      await Promise.allSettled([
        getApiHistory(),
        getLive()
      ]);

    let apiRounds = [];
    let liveRound = null;

    let historyStatus = "INDISPONIBLE";
    let liveStatus = "INDISPONIBLE";

    if (historyResult.status === "fulfilled") {
      apiRounds = normalizeRounds(historyResult.value.rounds);
      historyStatus = `${apiRounds.length} manches`;

    } else {
      historyStatus = `ERREUR : ${historyResult.reason.message}`;
      console.warn("Historique Render indisponible :", historyResult.reason);
    }

    if (liveResult.status === "fulfilled") {
      const game = liveResult.value;

      if (game.latest) {
        liveRound = normalizeRounds([game.latest])[0] || null;
      }

      liveStatus = game.stale
        ? `PÉRIMÉ (${game.age_seconds ?? "?"} s)`
        : `DISPONIBLE (${game.age_seconds ?? "?"} s)`;

    } else {
      liveStatus = `INDISPONIBLE : ${liveResult.reason.message}`;
      console.warn("Live Render indisponible :", liveResult.reason);
    }

    // Fusion avec comptage des doublons.
    const fusion = mergeRounds(
      archiveRounds,
      apiRounds,
      liveRound ? [liveRound] : []
    );

    const fusedRounds = fusion.rounds;

    const details = {
      archiveCount: archiveRounds.length,
      apiCount: apiRounds.length,
      duplicates: fusion.duplicates,
      liveStatus
    };

    setText(
      "apiStatus",
      `Archive OK · Historique Render : ${historyStatus} · ` +
      `Doublons : ${fusion.duplicates} · ` +
      `Manches uniques : ${fusedRounds.length} · Live : ${liveStatus}`
    );

    if (fusedRounds.length < CONFIG.MIN_ROUNDS) {
      displayNoSignal(
        `Historique insuffisant : ${fusedRounds.length}/${CONFIG.MIN_ROUNDS} manches.`
      );

      setText("adaptationStatus", "DONNÉES INSUFFISANTES");

      setText(
        "adaptationDetails",
        `Archive : ${archiveRounds.length} · ` +
        `API : ${apiRounds.length} · ` +
        `Doublons : ${fusion.duplicates} · ` +
        `Fusion unique : ${fusedRounds.length}.`
      );

      return;
    }

    const stats = adaptiveAnalysis(fusedRounds);

    if (!stats.valid) {
      displayNoSignal(stats.reason);
      setText("adaptationStatus", stats.regime.state);
      setText("adaptationDetails", stats.regime.details);
      return;
    }

    displaySignal(
      stats,
      analyseTime(fusedRounds),
      fusedRounds.length,
      details
    );

    console.log("AI CRASH BOT - ANALYSE", {
      archive: archiveRounds.length,
      apiHistory: apiRounds.length,
      live: liveRound ? 1 : 0,
      duplicates: fusion.duplicates,
      uniqueRounds: fusedRounds.length,
      coefficientCentral: stats.central,
      range: [stats.low, stats.high],
      window: stats.windowSize,
      score: stats.score,
      regime: stats.regime.state
    });

  } catch (error) {
    console.error("AI CRASH BOT :", error);

    displayNoSignal(`ERREUR ARCHIVE : ${error.message}`);

    setText(
      "apiStatus",
      "Archive indisponible : analyse interrompue."
    );

    setText("adaptationStatus", "ERREUR ARCHIVE");
    setText("adaptationDetails", error.message);

  } finally {
    analysing = false;
  }
}

/* DÉMARRAGE */

function initialize() {
  console.log("AI CRASH ADAPTIVE INTELLIGENCE démarré.");
  console.log("Archive obligatoire :", CONFIG.ARCHIVE_URL);
  console.log("API Render :", CONFIG.RENDER_BASE);
  console.log("Délai maximal :", CONFIG.REQUEST_TIMEOUT / 1000, "secondes");

  runAnalysis();

  setInterval(updateCountdown, 1000);
  setInterval(runAnalysis, CONFIG.REFRESH_MS);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initialize);
} else {
  initialize();
}
