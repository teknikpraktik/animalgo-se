/**
 * Underkanten i iOS-appen (Per, iPhone 16e, mätt på telefonen 2026-12-24): skärmen är 844 pt men layoutytan bara 797 pt, och fasta
 * ytor (startsidan, dialogerna) slutade vid 797, alltså 47 pt för högt. Glappet mäts (skärmens höjd minus fönstrets, stående läge,
 * 4–80 px) och sätts som `--ios-short`; globals.css förlänger fasta ytor nedåt med det. Utan glapp, eller utanför iOS-appen, är det 0.
 * Bekräftat på startsidan (PR #86: knapparna 48 pt från underkanten).
 */
export function iosShortPx(screenH: number, innerW: number, innerH: number): number {
  if (!(screenH > 0) || innerW > innerH) return 0; // bara stående
  const gap = Math.round(screenH - innerH);
  return gap >= 4 && gap <= 80 ? gap : 0;
}

/** Mäter glappet och sätter `--ios-short` på dokumentet. */
export function applyIosShort(): number {
  if (typeof document === "undefined") return 0;
  const root = document.documentElement;
  const short = root.classList.contains("ios-pwa") ? iosShortPx(screen.height, innerWidth, innerHeight) : 0;
  root.style.setProperty("--ios-short", `${short}px`);
  return short;
}
