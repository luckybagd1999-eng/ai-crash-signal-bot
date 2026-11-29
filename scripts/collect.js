
"use strict";

const fs = require("fs");
const path = require("path");

const API_KEY = process.env.GAMEDATA365_API_KEY;
const API_URL =
  "https://api.gamedata365.com/v1/crash/history?game=lucky_jet&limit=1000";

const ARCHIVE_DIR = path.join(__dirname, "..", "data");
const ARCHIVE_FILE = path.join(
  ARCHIVE_DIR,
  "lucky_jet_history.json"
);

async function main() {
  if (!API_KEY) {
    throw new Error("Secret GAMEDATA365_API_KEY absent.");
  }

  console.log("Connexion à GameData365...");

  const response = await fetch(API_URL, {
    headers: {
      "X-API-Key": API_KEY,
      "Accept": "application/json"
    },
    signal: AbortSignal.timeout(30000)
  });

  const data = await response.json();

  if (!response.ok || data.status === "error") {
    throw new Error(
      data.message || data.error || `Erreur HTTP ${response.status}`
    );
  }

  if (!Array.isArray(data.rounds)) {
    throw new Error("Format historique invalide.");
  }

  fs.mkdirSync(ARCHIVE_DIR, { recursive: true });

  let archive = {
    game: "lucky_jet",
    createdAt: new Date().toISOString(),
    lastCollectedAt: null,
    totalRounds: 0,
    rounds: []
  };

  if (fs.existsSync(ARCHIVE_FILE)) {
    archive = JSON.parse(
      fs.readFileSync(ARCHIVE_FILE, "utf8")
    );
  }

  const knownIds = new Set(
    archive.rounds.map(round => String(round.round_id))
  );

  let added = 0;

  for (const round of data.rounds) {
    if (!round.round_id) continue;

    const id = String(round.round_id);

    if (knownIds.has(id)) continue;

    const multiplier = Number(round.multiplier);

    if (!Number.isFinite(multiplier) || multiplier < 1) {
      continue;
    }

    archive.rounds.push({
      round_id: id,
      multiplier,
      timestamp: round.timestamp || null,
      backfilled: Boolean(round.backfilled)
    });

    knownIds.add(id);
    added++;
  }

  archive.rounds.sort((a, b) => {
    return new Date(a.timestamp || 0) -
      new Date(b.timestamp || 0);
  });

  archive.lastCollectedAt = new Date().toISOString();
  archive.totalRounds = archive.rounds.length;

  fs.writeFileSync(
    ARCHIVE_FILE,
    JSON.stringify(archive, null, 2) + "\n"
  );

  console.log("Collecte terminée.");
  console.log("Manches reçues :", data.rounds.length);
  console.log("Nouvelles manches :", added);
  console.log("Total archivé :", archive.totalRounds);
  console.log("Prochain curseur disponible :", Boolean(data.next_cursor));
}

main().catch(error => {
  console.error("ÉCHEC DU COLLECTEUR :", error.message);
  process.exit(1);
});
                              
