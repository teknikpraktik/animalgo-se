// Origin: teknikpraktik/solosurvival@033a121 src/app/_client/build.ts
/** Commit/bygg-id som kompilerades in i den här versionen (next.config.mjs). */
export const BUILD_ID: string = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";

export const APP_VERSION: string = process.env.NEXT_PUBLIC_APP_VERSION ?? "0.0.0";
export const BUILD_TIME: string | null = process.env.NEXT_PUBLIC_BUILD_TIME ?? null;

/**
 * Versionsraden på startsidan: "v0.1.0 · 24/12 15:05 · 5bdefc6c6a73". Byggtiden visas i svensk tid, så att den går att jämföra med när
 * driftsättningen gjordes. Utan byggtid (lokalt läge) visas bara version och commit.
 */
export function versionLabel(version = APP_VERSION, builtAtIso = BUILD_TIME, id = BUILD_ID): string {
  const parts = [`v${version}`];
  const d = builtAtIso ? new Date(builtAtIso) : null;
  if (d && !Number.isNaN(d.getTime())) {
    const f = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }).formatToParts(d);
    const g = (t: string) => f.find((x) => x.type === t)?.value ?? "";
    parts.push(`${g("day")}/${g("month")} ${g("hour")}:${g("minute")}`);
  }
  parts.push(id.slice(0, 7));
  return parts.join(" · ");
}
