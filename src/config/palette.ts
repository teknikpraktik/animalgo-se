/**
 * Färger som behövs utanför stilmallen: kartlagren (MapLibre) och SVG-figurerna kan inte läsa CSS-variabler. Samma värden som i
 * src/app/styles/tokens.css (testet design.test.ts jämför dem).
 */
export const PALETTE = {
  blueberry: "#211b50", midnight: "#152d52", dusk: "#5065ac", lake: "#85d5d5", lakeDeep: "#1c6a73",
  berry: "#fa788a", berryDeep: "#b83f63", peach: "#ffab91", moon: "#fff3dc", paper: "#fff9f0",
} as const;

/**
 * Reservatens färg per nivå 0–7, från sjöblått genom indigo och plommon till hallon; nivå 7 är diamant. Samma skala i Mina reservat och på
 * kartan, där skogen redan är grön. Alla klarar vit text (minst 4,5:1) och går att läsa på papper.
 */
export const LEVEL_COLOR = ["#5b5678", "#23708f", "#3a64b5", "#5b50b0", "#8a479f", "#a2417f", "#b83f63", "#14618c"] as const;

/** Spelarens eget spår på kartan. */
export const TRACK_COLOR = "#d8345f";
