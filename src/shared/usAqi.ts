const MAX_AQI = 500;

/** [concentration low, concentration high, AQI low, AQI high] */
type Breakpoint = readonly [number, number, number, number];

// US EPA breakpoints (PM2.5 as revised in 2024), µg/m³.
const PM25: readonly Breakpoint[] = [
  [0, 9.0, 0, 50],
  [9.1, 35.4, 51, 100],
  [35.5, 55.4, 101, 150],
  [55.5, 125.4, 151, 200],
  [125.5, 225.4, 201, 300],
  [225.5, 325.4, 301, 500],
];

const PM10: readonly Breakpoint[] = [
  [0, 54, 0, 50],
  [55, 154, 51, 100],
  [155, 254, 101, 150],
  [255, 354, 151, 200],
  [355, 424, 201, 300],
  [425, 604, 301, 500],
];

function subIndex(concentration: number, table: readonly Breakpoint[], decimals: number): number {
  const factor = 10 ** decimals;
  // EPA truncates concentrations before lookup (PM2.5 to 0.1, PM10 to an integer).
  const c = Math.floor(concentration * factor) / factor;
  const row = table.find(([, high]) => c <= high);
  if (!row) return MAX_AQI; // beyond the top breakpoint
  const [cLow, cHigh, iLow, iHigh] = row;
  return Math.round(((iHigh - iLow) / (cHigh - cLow)) * (Math.max(c, cLow) - cLow) + iLow);
}

/**
 * Estimates US AQI from current PM2.5 and PM10 concentrations. Official AQI uses 24-hour
 * averages, so the UI labels this value as an estimate.
 */
export function estimateUsAqi(pm25: number | null, pm10: number | null): number | null {
  const values: number[] = [];
  if (pm25 !== null && Number.isFinite(pm25) && pm25 >= 0) values.push(subIndex(pm25, PM25, 1));
  if (pm10 !== null && Number.isFinite(pm10) && pm10 >= 0) values.push(subIndex(pm10, PM10, 0));
  return values.length > 0 ? Math.max(...values) : null;
}
