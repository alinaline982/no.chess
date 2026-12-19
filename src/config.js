export const ENGINES = {
  nova: { name: "Nova", path: "engine/nova.js" },
  stockfish: { name: "Stockfish", path: "engine/stockfish-19.js" },
};

export const NAMES = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };

export const FILES = "abcdefgh";

export const SETTINGS_KEY = "chess-settings";

export const GAME_KEY = "chess-game";

export const EVE_KEY = "chess-eve-game";

export const SETTING_IDS = [
  "timeSel",
  "threadsIn",
  "hashSel",
  "skillIn",
  "eveTime",
  "eveSkillW",
  "eveSkillB",
];
