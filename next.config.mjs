import { readFileSync } from "node:fs";
import { buildId } from "./build-id.mjs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

/**
 * Statisk export (spec: ingen server, inga API-routes). HTTP-huvuden kan inte sättas av Next i exportläge; de ligger i vercel.json.
 * `trailingSlash` ger /walk/index.html, som alla statiska värdar serverar utan omskrivningsregler.
 */
/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  trailingSlash: true,
  reactStrictMode: true,
  images: { unoptimized: true },
  // Versionen visas diskret på startsidan (version · byggtid · commit), så att spelaren ser att appen är den senaste.
  env: { NEXT_PUBLIC_BUILD_ID: buildId(), NEXT_PUBLIC_APP_VERSION: pkg.version, NEXT_PUBLIC_BUILD_TIME: new Date().toISOString() },
};
export default nextConfig;
