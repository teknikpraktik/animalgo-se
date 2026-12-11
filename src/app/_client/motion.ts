/** Telefonens inställning för reducerad rörelse (plan fas 3, 1B). Animationer i JavaScript frågar här; CSS använder mediefrågan direkt. */
export function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
