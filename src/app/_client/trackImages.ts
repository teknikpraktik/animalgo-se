import { MEDAL_COLOR, type Medal } from "@/config/medals";
import { PALETTE } from "@/config/palette";
import { TRACK_GROUPS, TRACK_SHAPES, type TrackGroup } from "@/config/tracks";

/** Bildens namn i kartan: `track-<grupp>-<metall>`. */
export const trackImageId = (g: TrackGroup, medal: Medal) => `track-${g}-${medal}`;
export const TRACK_IMAGE_IDS = TRACK_GROUPS.flatMap((g) => (Object.keys(MEDAL_COLOR) as Medal[]).map((m) => trackImageId(g, m)));
/** Bildens pixeltäthet: 64 px för 16 px på kartan, skarpt också när den förstoras på en telefon. */
export const TRACK_PIXEL_RATIO = 4;

/** Ritar ett avtryck i metallens färg med ljus kant. Null om namnet inte är ett spår (eller om canvas saknas). */
export function trackImage(id: string): ImageData | null {
  const [kind, g, m] = id.split("-");
  const shape = kind === "track" ? TRACK_SHAPES[g as TrackGroup] : undefined, color = MEDAL_COLOR[m as Medal];
  if (!shape || !color) return null;
  const n = 64, c = document.createElement("canvas");
  c.width = c.height = n;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const k = (n / 32) * 0.92;
  ctx.translate(n * 0.04, n * 0.04);
  ctx.scale(k, k);
  ctx.lineJoin = ctx.lineCap = "round";
  const fill = new Path2D();
  for (const d of shape.paths ?? []) fill.addPath(new Path2D(d));
  for (const [x, y, rx, ry, deg] of shape.ellipses ?? []) { const e = new Path2D(); e.ellipse(x, y, rx, ry, (deg * Math.PI) / 180, 0, 2 * Math.PI); fill.addPath(e); }
  const lines = shape.lines ? new Path2D(shape.lines.d) : null;
  ctx.strokeStyle = PALETTE.paper;
  ctx.lineWidth = 2.6;
  ctx.stroke(fill);
  if (lines) { ctx.lineWidth = shape.lines!.w + 2.6; ctx.stroke(lines); }
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.fill(fill);
  if (lines) { ctx.lineWidth = shape.lines!.w; ctx.stroke(lines); }
  return ctx.getImageData(0, 0, n, n);
}
