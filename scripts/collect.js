
"use strict";

const fs = require("fs");
const path = require("path");

const API_KEY = process.env.GAMEDATA365_API_KEY;
const API_BASE = "https://api.gamedata365.com/v1/crash/history";

const ARCHIVE_DIR = path.join(__dirname, "..", "data");
const ARCHIVE_FILE = path.join(ARCHIVE_DIR, "lucky_jet_history.json");

async function getPage(cursor) {
  const params = new URLSearchParams({
    game: "lucky_jet",
    limit: "1000"
  });

  if (cursor) params.set("cursor", cursor);

  const response = await fetch(`${API_BASE}?${params}`, {
    headers: {
      "X-API-Key": API_KEY,
      "Accept": "application/json"
    },
    signal: AbortSignal.timeout(30000)
  });

  const data = await response.json();

  if (!response.ok || data.status === "error") {
    throw new Error(
      data.message || data.error || `HTTP ${response.status}`
    );
  }

  if (!Array.isArray(data.rounds)) {
    throw new Error("Réponse historique invalide.");
  }

  return data;
}

async function main() {
  if (!API_KEY) throw new Error("Clé API absente.");

  fs.mkdirSync(ARCHIVE_DIR, { recursive: true });

  let archive = {
    game: "lucky_jet",
    createdAt: new Date().toISOString(),
    lastCollectedAt: null,
    totalRounds: 0,
    rounds: []
  };

  if (fs.existsSync(ARCHIVE_FILE)) {
    archive = JSON.parse(fs.readFileSync(ARCHIVE_FILE, "utf8"));
  }

  const knownIds = new Set(
    archive.rounds.map(r => String(r.round_id))
  );

  let cursor = null;
  let added = 0;
  let pages = 0;
  let foundOldRound = false;
  const usedCursors = new Set();

  console.log("Début de la collecte paginée...");

  while (!foundOldRound) {
    const data = await getPage(cursor);
    pages++;

    console.log(`Page ${pages} : ${data.rounds.length} manches`);

    for (const round of data.rounds) {
      if (!round.round_id) continue;

      const id = String(round.round_id);

      if (knownIds.has(id)) {
        foundOldRound = true;
        break;
      }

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

    if (foundOldRound || !data.next_cursor) break;

    cursor = data.next_cursor;

    if (usedCursors.has(cursor)) {
      throw new Error("Curseur répété : arrêt de sécurité.");
    }

    usedCursors.add(cursor);
  }

  archive.rounds.sort((a, b) =>
    new Date(a.timestamp || 0) - new Date(b.timestamp || 0)
  );

  archive.lastCollectedAt = new Date().toISOString();
  archive.totalRounds = archive.rounds.length;

  fs.writeFileSync(
    ARCHIVE_FILE,
    JSON.stringify(archive, null, 2) + "\n"
  );

  console.log("Collecte terminée.");
  console.log("Pages consultées :", pages);
  console.log("Nouvelles manches :", added);
  console.log("Total archivé :", archive.totalRounds);
  console.log("Ancienne manche retrouvée :", foundOldRound);
  console.log("Plus de pages disponibles :", !cursor || !foundOldRound);
}

main().catch(error => {
  console.error("ÉCHEC :", error.message);
  process.exit(1);
});
