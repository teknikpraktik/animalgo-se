"use client";
import { useEffect } from "react";
import { applyIosShort } from "./iosFit";

/** Förlänger fasta ytor till skärmens underkant i iOS-appen (se iosFit.ts). Mäts vid start och när fönstret ändrar storlek. */
export function IosFit() {
  useEffect(() => {
    applyIosShort();
    const on = () => applyIosShort();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return null;
}
