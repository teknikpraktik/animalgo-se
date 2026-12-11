import type { AnimalImage, AnimalImages, PoseImages } from "@/app/_client/CameraView";

/**
 * Variantbilder (plan fas 3, 1D). En variant (svart ekorre, mörk räv …) har egna bilder av samma poser som artens bildark, med samma
 * filnamn (`side-stand`, `front-lie` …). Artens handvalda koppling vinkel × pose → bild återanvänds: varje bild byts mot variantens bild
 * av samma pose, och saknas den mot variantens närmaste pose, aldrig mot den vanliga individens bild. En variant utan bilder ritas som i dag.
 */
export interface VariantImages { poses: Record<string, AnimalImage>; license?: string }

const ANGLES = ["side", "quarter", "front"] as const;
const POSTURES = ["stand", "lie"] as const;

/** Bildens pose ur filnamnet: "/animals/lynx/front-stand-flip.webp" → "front-stand-flip". */
export const poseName = (src: string) => src.slice(src.lastIndexOf("/") + 1).replace(/\.[a-z0-9]+$/i, "");

/**
 * Variantens poser i ordning, närmast först: samma pose (med spegling, utan), samma hållning i närmaste vinkel, sedan den andra hållningen
 * i samma och närmaste vinkel.
 */
export function nearestPoses(pose: string): string[] {
  const base = pose.replace(/-flip$/, "");
  const [angle, posture] = base.split("-") as [string, string];
  const ai = ANGLES.indexOf(angle as (typeof ANGLES)[number]);
  const order: string[] = [pose, base];
  if (ai < 0 || !POSTURES.includes(posture as (typeof POSTURES)[number])) return [...new Set(order)];
  const byAngle = [...ANGLES].sort((a, b) => Math.abs(ANGLES.indexOf(a) - ai) - Math.abs(ANGLES.indexOf(b) - ai));
  for (const p of [posture, ...POSTURES.filter((x) => x !== posture)]) for (const a of byAngle) order.push(`${a}-${p}`);
  return [...new Set(order)];
}

function swap(im: AnimalImage, v: VariantImages): AnimalImage {
  for (const p of nearestPoses(poseName(im.src))) if (v.poses[p]) return v.poses[p]!;
  // Ingen närliggande pose: variantens första bild (aldrig den vanliga individens).
  return Object.values(v.poses)[0]!;
}

const swapPoses = (p: PoseImages, v: VariantImages): PoseImages => ({ calm: swap(p.calm, v), alert: swap(p.alert, v), ...(p.rest ? { rest: swap(p.rest, v) } : {}) });

/** Bilderna för en individ: variantens om den har bilder, annars artens. */
export function imagesFor(views: AnimalImages, variant?: string, variants?: Record<string, VariantImages>): AnimalImages {
  const v = variant ? variants?.[variant] : undefined;
  if (!v || !Object.keys(v.poses).length) return views;
  return { side: swapPoses(views.side, v), front: swapPoses(views.front, v), back: swapPoses(views.back, v), ...(views.quarter ? { quarter: swapPoses(views.quarter, v) } : {}) };
}
