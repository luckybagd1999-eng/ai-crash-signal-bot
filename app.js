
"use strict";

/* =====================================================
   AI CRASH SIGNAL BOT
   LUCKY JET - ADAPTIVE INTELLIGENCE
   ARCHIVE GITHUB + GAMEDATA365 LIVE
   SANS NEMOTRON
===================================================== */

const CONFIG = {
  ARCHIVE_URL: "./data/lucky_jet_history.json",

  API_BASE: "https://api.gamedata365.com",
  GAME_ID: "lucky_jet",

  HISTORY_LIMIT: 100,

  REFRESH_MS: 60000,
  REQUEST_TIMEOUT: 25000,

  MIN_COEFFICIENT: 1.50,
  MIN_ROUNDS: 40,
  MIN_HITS: 2,

  MIN_PREPARATION_SECONDS: 60,

  WINDOWS: [
    10, 20, 30, 50, 100, 200,
    500, 1000, 2000, 5000
  ]
};

/* =====================================================
   VARIABLES
===================================================== */

const $ = id => document.getElementById(id);

let apiKey = "";
let analysing = false;
let refreshTimer = null;

let nextEstimatedTime = null;
let lastRoundTimestamp = null;

let lastAnalysis = null;

/* =====================================================
   OUTILS
===================================================== */

function setText(id, value) {
  const element = $(id);
  if (element) element.textContent = value;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function average(values) {
  if (!values.length) return 0;

  return values.reduce((a, b) => a + b, 0) /
    values.length;
}

function median(values) {
  if (!values.length) return 0;

  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function quantile(values, q) {
  if (!values.length) return 0;

  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * q;

  const low = Math.floor(position);
  const high = Math.ceil(position);

  return sorted[low] +
    (sorted[high] - sorted[low]) * (position - low);
}

function standardDeviation(values) {
  if (values.length < 2) return 0;

  const mean = average(values);

  return Math.sqrt(
    average(values.map(v => (v - mean) ** 2))
  );
}

function formatMultiplier(value) {
  return Number(value).toFixed(2) + "x";
}

function parseTimestamp(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (typeof value === "number" || /^\d+$/.test(String(value))) {
    let number = Number(value);

    if (!Number.isFinite(number)) return null;

    if (number < 100000000000) {
      number *= 1000;
    }

    return number;
  }

  const parsed = Date.parse(value);

  return Number.isFinite(parsed) ? parsed : null;
}

function timeoutSignal(milliseconds) {
  const controller = new AbortController();

  const timer = setTimeout(
    () => controller.abort(),
    milliseconds
  );

  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer)
  };
}

/* =====================================================
   INTERFACE API
   LE CHAMP EST CRÉÉ AUTOMATIQUEMENT
===================================================== */

function createApiInterface() {
  if ($("apiConnection")) return;

  const panel = document.createElement("section");

  panel.id = "apiConnection";

  panel.style.cssText = `
    background:#101d33;
    border:1px solid #2a4168;
    border-radius:14px;
    padding:15px;
    margin-bottom:15px;
  `;

  panel.innerHTML = `
    <div style="
      color:#7db6ff;
      font-size:13px;
      font-weight:bold;
      margin-bottom:10px;
      text-align:center;
    ">
      CONNEXION GAMEDATA365
    </div>

    <input
      id="apiKey"
      type="password"
      autocomplete="off"
      placeholder="Entre ta clé API GameData365"
      style="
        width:100%;
        padding:13px;
        border-radius:8px;
        border:1px solid #354d70;
        background:#0b1629;
        color:white;
        font-size:14px;
        box-sizing:border-box;
      "
    >

    <button
      id="analyze"
      type="button"
      style="
        width:100%;
        margin-top:10px;
        padding:13px;
        border:0;
        border-radius:8px;
        background:#1676df;
        color:white;
        font-weight:bold;
        font-size:14px;
      "
    >
      CONNECTER ET ANALYSER
    </button>

    <div
      id="apiStatus"
      style="
        color:#91a6c9;
        font-size:11px;
        text-align:center;
        margin-top:10px;
        line-height:1.5;
      "
    >
      La clé API n'est pas encore connectée.
    </div>
  `;

  const dashboard = document.querySelector(".dashboard");
  const mainPanel = document.querySelector(".panel");

  if (dashboard && mainPanel) {
    dashboard.insertBefore(panel, mainPanel);
  } else {
    document.body.prepend(panel);
  }

  $("analyze").addEventListener("click", () => {
    const enteredKey = $("apiKey").value.trim();

    if (!enteredKey) {
      setText("apiStatus", "Entre d'abord ta clé API.");
      return;
    }

    apiKey = enteredKey;

    runAnalysis();
  });
}

/* =====================================================
   REQUÊTES HTTP
===================================================== */

async function fetchJSON(url, headers = {}) {
  const request = timeoutSignal(CONFIG.REQUEST_TIMEOUT);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Accept": "application/json",
        ...headers
      },
      cache: "no-store",
      credentials: "omit",
      signal: request.signal
    });

    if (!response.ok) {
      throw new Error("HTTP " + response.status);
    }

    const data = await response.json();

    if (data.status === "error") {
      throw new Error(
        data.message || data.error || "Erreur API"
      );
    }

    return data;

  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Délai de connexion dépassé.");
    }

    throw error;

  } finally {
    request.clear();
  }
}

/* =====================================================
   SOURCE 1 : ARCHIVE GITHUB PERMANENTE
===================================================== */

async function getArchive() {
  const url =
    CONFIG.ARCHIVE_URL +
    "?nocache=" + Date.now();

  const data = await fetchJSON(url);

  if (!data || !Array.isArray(data.rounds)) {
    throw new Error("Format de l'archive GitHub invalide.");
  }

  return data;
}

/* =====================================================
   SOURCE 2 : HISTORIQUE GAMEDATA365
===================================================== */

async function getRecentHistory() {
  if (!apiKey) {
    throw new Error("Clé GameData365 absente.");
  }

  const params = new URLSearchParams({
    game: CONFIG.GAME_ID,
    limit: String(CONFIG.HISTORY_LIMIT)
  });

  const url =
    CONFIG.API_BASE +
    "/v1/crash/history?" +
    params.toString();

  const data = await fetchJSON(url, {
    "X-API-Key": apiKey
  });

  if (!Array.isArray(data.rounds)) {
    throw new Error("Historique GameData365 invalide.");
  }

  return data.rounds;
}

/* =====================================================
   SOURCE 3 : DONNÉES LIVE GAMEDATA365
===================================================== */

async function getLiveData() {
  if (!apiKey) {
    throw new Error("Clé GameData365 absente.");
  }

  const url = CONFIG.API_BASE + "/v1/crash/live";

  const data = await fetchJSON(url, {
    "X-API-Key": apiKey
  });

  let games = [];

  if (Array.isArray(data.games)) {
    games = data.games;
  } else if (data.games && typeof data.games === "object") {
    games = Object.values(data.games);
  }

  const game = games.find(item =>
    String(item.game_id || "").toLowerCase() ===
    CONFIG.GAME_ID
  );

  if (!game) {
    throw new Error("Lucky Jet absent du flux Live.");
  }

  return {
    game,
    latest: game.latest || null,
    stale: Boolean(game.stale),
    ageSeconds: game.age_seconds ?? null
  };
}

/* =====================================================
   NORMALISATION DES DONNÉES
===================================================== */

function normalizeRounds(rounds, source) {
  const result = [];

  if (!Array.isArray(rounds)) return result;

  rounds.forEach((round, index) => {
    const rawMultiplier =
      round.multiplier ??
      round.coefficient ??
      round.crash_point ??
      round.crashPoint ??
      round.result ??
      round.value;

    const multiplier = Number(rawMultiplier);

    if (!Number.isFinite(multiplier) || multiplier < 1) {
      return;
    }

    const rawTimestamp =
      round.timestamp ??
      round.created_at ??
      round.createdAt ??
      round.date ??
      round.time;

    const timestamp = parseTimestamp(rawTimestamp);

    const rawId =
      round.round_id ??
      round.roundId ??
      round.id ??
      round.game_round_id;

    let id;

    if (rawId !== undefined && rawId !== null) {
      id = String(rawId);
    } else if (timestamp !== null) {
      id = timestamp + "-" + multiplier;
    } else {
      id = source + "-unknown-" + index;
    }

    result.push({
      id,
      multiplier,
      timestamp,
      source
    });
  });

  return result;
}

/* =====================================================
   FUSION DES TROIS SOURCES
===================================================== */

function mergeHistory(archiveRounds, apiRounds) {
  const merged = new Map();

  for (const round of archiveRounds) {
    merged.set(round.id, round);
  }

  let addedFromAPI = 0;

  for (const round of apiRounds) {
    if (!merged.has(round.id)) {
      merged.set(round.id, round);
      addedFromAPI++;
    }
  }

  const result = [...merged.values()];

  result.sort((a, b) => {
    if (a.timestamp !== null && b.timestamp !== null) {
      return a.timestamp - b.timestamp;
    }

    if (a.timestamp !== null) return -1;
    if (b.timestamp !== null) return 1;

    return 0;
  });

  return {
    rounds: result,
    archiveCount: archiveRounds.length,
    apiCount: apiRounds.length,
    addedFromAPI
  };
}

/* =====================================================
   RÉGIME STATISTIQUE
===================================================== */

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
  let details = "Distribution statistique relativement stable.";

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

/* =====================================================
   ÉVALUATION DES FENÊTRES
===================================================== */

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

  /*
    Bonus léger aux fenêtres récentes :
    l'historique long reste exploité,
    mais les changements récents comptent.
  */

  const recencyBonus =
    size <= 20 ? 8 :
    size <= 50 ? 6 :
    size <= 100 ? 4 :
    size <= 200 ? 2 : 0;

  const score = Math.round(clamp(
    frequencyScore * 0.40 +
    stabilityScore * 0.40 +
    sampleQuality * 0.15 +
    recencyBonus,
    0,
    100
  ));

  return {
    size,
    central,
    low,
    high,
    hitRate,
    successfulCount: successful.length,
    stabilityScore,
    score
  };
}

/* =====================================================
   MOTEUR ADAPTATIF
===================================================== */

function adaptiveAnalysis(rounds) {
  const regime = analyseRegime(rounds);

  const evaluations = CONFIG.WINDOWS
    .map(size => evaluateWindow(rounds, size))
    .filter(Boolean);

  if (!evaluations.length) {
    return {
      valid: false,
      regime,
      reason: "Aucune fenêtre statistique exploitable."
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
    lightLabel = "VERT — STABILITÉ STATISTIQUE";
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

/* =====================================================
   ANALYSE DES HORAIRES
===================================================== */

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

/* =====================================================
   FEUX STATISTIQUES
===================================================== */

function updateTrafficLight(light, label) {
  ["lightGreen", "lightOrange", "lightRed"].forEach(id => {
    const element = $(id);

    if (element) {
      element.classList.remove("active");
    }
  });

  const mapping = {
    GREEN: "lightGreen",
    ORANGE: "lightOrange",
    RED: "lightRed"
  };

  const selected = $(mapping[light]);

  if (selected) {
    selected.classList.add("active");
  }

  setText("lightLabel", label);
}

/* =====================================================
   COMPTE À REBOURS
===================================================== */

function updateCountdown() {
  if (!nextEstimatedTime) return;

  const remaining = Math.max(
    0,
    Math.floor((nextEstimatedTime - Date.now()) / 1000)
  );

  const hours = Math.floor(remaining / 3600);
  const minutes = Math.floor((remaining % 3600) / 60);
  const seconds = remaining % 60;

  const countdown = [hours, minutes, seconds]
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

/* =====================================================
   AFFICHAGE SANS SIGNAL
===================================================== */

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

/* =====================================================
   AFFICHAGE DU SIGNAL
===================================================== */

function displaySignal(stats, timing, counts, live) {
  setText("coefficient", formatMultiplier(stats.central));

  setText(
    "range",
    formatMultiplier(stats.low) +
    " – " +
    formatMultiplier(stats.high)
  );

  updateTrafficLight(stats.light, stats.lightLabel);

  let liveLabel = "LIVE INDISPONIBLE";

  if (live) {
    if (live.stale) {
      liveLabel = "LIVE ANCIEN";
    } else {
      liveLabel = "LIVE CONNECTÉ";
    }
  }

  setText(
    "signalStatus",
    "Archive : " + counts.archiveCount +
    " · Historique API : " + counts.apiCount +
    " · Fusion : " + counts.total +
    " manches · " + liveLabel
  );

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

/* =====================================================
   ADAPTATION AUTOMATIQUE
===================================================== */

function displayAdaptation(stats, counts, live, apiError) {
  setText("adaptationStatus", stats.regime.state);

  let details = stats.regime.details;

  details +=
    " Historique fusionné : " + counts.total +
    " manches. Archive : " + counts.archiveCount +
    ". API récente : " + counts.apiCount + ".";

  if (stats.valid) {
    details +=
      " Fenêtre retenue : " + stats.windowSize +
      ". Score descriptif : " + stats.score + "/100.";
  }

  if (live) {
    details += live.stale
      ? " Flux Live signalé comme ancien."
      : " Flux Live reçu.";
  }

  if (apiError) {
    details += " Attention : " + apiError;
  }

  setText("adaptationDetails", details);
}

/* =====================================================
   ANALYSE PRINCIPALE
===================================================== */

async function runAnalysis() {
  if (analysing) return;

  analysing = true;

  setText("signalStatus", "CHARGEMENT DES TROIS SOURCES...");
  setText("adaptationStatus", "ANALYSE EN COURS");

  try {
    
    /*
      L'archive est obligatoire.
      Les deux appels GameData365 sont indépendants.
      Une panne API ne détruit pas l'analyse historique.
    */

    const archivePromise = getArchive();

    let historyPromise;
    let livePromise;

    if (apiKey) {
      historyPromise = getRecentHistory();
      livePromise = getLiveData();
    } else {
      historyPromise = Promise.reject(
        new Error("Clé API non renseignée.")
      );

      livePromise = Promise.reject(
        new Error("Clé API non renseignée.")
      );
    }

    const archiveResult = await archivePromise;

    const [historyResult, liveResult] = await Promise.allSettled([
      historyPromise,
      livePromise
    ]);

    const archiveRounds = normalizeRounds(
      archiveResult.rounds,
      "archive"
    );

    let apiRounds = [];
    let live = null;
    let apiError = null;

    if (historyResult.status === "fulfilled") {
      apiRounds = normalizeRounds(
        historyResult.value,
        "gamedata365"
      );
    } else {
      apiError = historyResult.reason.message;
    }

    if (liveResult.status === "fulfilled") {
      live = liveResult.value;
    } else {
      apiError = apiError
        ? apiError + " / Live : " + liveResult.reason.message
        : "Live : " + liveResult.reason.message;
    }

    /*
      Ajouter le résultat Live uniquement s'il possède
      un identifiant ou un horodatage exploitable.
    */

    if (live && live.latest) {
      const latest = live.latest;

      const hasIdentity =
        latest.round_id !== undefined ||
        latest.roundId !== undefined ||
        latest.id !== undefined ||
        latest.timestamp !== undefined ||
        latest.created_at !== undefined;

      if (hasIdentity) {
        const liveRound = normalizeRounds(
          [latest],
          "live"
        );

        apiRounds = apiRounds.concat(liveRound);
      }
    }

    const merged = mergeHistory(
      archiveRounds,
      apiRounds
    );

    const rounds = merged.rounds;

    const counts = {
      archiveCount: archiveRounds.length,
      apiCount: apiRounds.length,
      total: rounds.length
    };

    console.log("ARCHIVE GITHUB :", counts.archiveCount);
    console.log("GAMEDATA365 :", counts.apiCount);
    console.log("HISTORIQUE FUSIONNÉ :", counts.total);
    console.log("NOUVELLES MANCHES API :", merged.addedFromAPI);
    console.log("LIVE :", live);

    if (rounds.length < CONFIG.MIN_ROUNDS) {
      displayNoSignal(
        "Historique insuffisant : " +
        rounds.length + "/" + CONFIG.MIN_ROUNDS
      );

      setText("adaptationStatus", "DONNÉES INSUFFISANTES");

      setText(
        "adaptationDetails",
        "Archive et API ne fournissent pas assez de manches."
      );

      return;
    }

    const stats = adaptiveAnalysis(rounds);

    displayAdaptation(stats, counts, live, apiError);

    if (!stats.valid) {
      displayNoSignal(stats.reason);
      return;
    }

    const timing = analyseTime(rounds);

    displaySignal(stats, timing, counts, live);

    lastAnalysis = {
      rounds,
      stats,
      counts,
      live
    };

    console.log("ANALYSE FINALE :", {
      archive: counts.archiveCount,
      api: counts.apiCount,
      total: counts.total,
      central: stats.central,
      range: [stats.low, stats.high],
      window: stats.windowSize,
      score: stats.score,
      light: stats.light,
      regime: stats.regime.state
    });

    if ($("apiStatus")) {
      if (apiError) {
        setText(
          "apiStatus",
          "Archive OK. Connexion GameData365 partielle : " + apiError
        );
      } else {
        setText(
          "apiStatus",
          "GameData365 connecté · Archive et Live actualisés."
        );
      }
    }

  } catch (error) {
    console.error("AI CRASH BOT :", error);

    displayNoSignal(
      "ERREUR : " + error.message
    );

    setText("adaptationStatus", "ERREUR");
    setText("adaptationDetails", error.message);

    if ($("apiStatus")) {
      setText("apiStatus", error.message);
    }

  } finally {
    analysing = false;
  }
}

/* =====================================================
   INITIALISATION
===================================================== */

function initialize() {
  createApiInterface();

  console.log("AI CRASH SIGNAL BOT démarré.");
  console.log("Source 1 : archive GitHub permanente.");
  console.log("Source 2 : historique GameData365.");
  console.log("Source 3 : GameData365 Live.");
  console.log("Seuil minimum :", CONFIG.MIN_COEFFICIENT);

  setText(
    "signalStatus",
    "En attente de la connexion GameData365."
  );

  setText(
    "adaptationStatus",
    "EN ATTENTE"
  );

  setText(
    "adaptationDetails",
    "Connecte la clé API pour lancer l'analyse combinée."
  );

  setInterval(updateCountdown, 1000);

  if (refreshTimer) {
    clearInterval(refreshTimer);
  }

  refreshTimer = setInterval(() => {
    if (apiKey) {
      runAnalysis();
    }
  }, CONFIG.REFRESH_MS);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initialize);
} else {
  initialize();
}
