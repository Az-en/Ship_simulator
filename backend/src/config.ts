function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Simulated seconds that pass per real second. */
export const SIM_TIME_SCALE = positiveNumber(process.env.SIM_TIME_SCALE, 60);

/** Fuel burned per nautical mile sailed, in tons. */
export const FUEL_TONS_PER_NM = positiveNumber(process.env.FUEL_TONS_PER_NM, 5);
