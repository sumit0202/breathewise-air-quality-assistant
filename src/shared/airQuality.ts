import type { AqiCategory, AirQualityReading, CleanerWindow, HourlyPoint } from './types.ts';

/** US EPA AQI breakpoints (upper bound inclusive) with plain-language guidance. */
const CATEGORIES: ReadonlyArray<AqiCategory & { max: number }> = [
  {
    level: 0,
    max: 50,
    label: 'Good',
    guidance: 'Air quality is considered satisfactory for most people.',
  },
  {
    level: 1,
    max: 100,
    label: 'Moderate',
    guidance: 'Acceptable for most people; unusually sensitive people may notice effects.',
  },
  {
    level: 2,
    max: 150,
    label: 'Unhealthy for sensitive groups',
    guidance: 'Children, older adults and people with heart or lung conditions should take care.',
  },
  {
    level: 3,
    max: 200,
    label: 'Unhealthy',
    guidance: 'Everyone may begin to feel effects; sensitive groups should take extra care.',
  },
  {
    level: 4,
    max: 300,
    label: 'Very unhealthy',
    guidance: 'A health alert level: everyone should reduce time and exertion outdoors.',
  },
  {
    level: 5,
    max: Number.POSITIVE_INFINITY,
    label: 'Hazardous',
    guidance: 'Emergency conditions: stay indoors where possible and follow local advisories.',
  },
];

export function categorizeAqi(aqi: number | null): AqiCategory | null {
  if (aqi === null || !Number.isFinite(aqi) || aqi < 0) return null;
  const match = CATEGORIES.find((category) => Math.round(aqi) <= category.max) ?? CATEGORIES[5]!;
  return { level: match.level, label: match.label, guidance: match.guidance };
}

export function readingCategory(reading: AirQualityReading | null): AqiCategory | null {
  return reading ? categorizeAqi(reading.usAqi) : null;
}

/** Cleaner window computed only from the forecast source, against that source's own baseline. */
export function readingCleanerWindow(reading: AirQualityReading): CleanerWindow | null {
  return findCleanerWindow(reading.hourly, reading.forecastBaselineAqi ?? reading.usAqi);
}

/** `YYYY-MM-DDTHH:mm` → `HH:mm`, without timezone conversion (times are already local). */
export function formatLocalTime(localTime: string): string {
  const match = /T(\d{2}:\d{2})/.exec(localTime);
  return match?.[1] ?? localTime;
}

/** e.g. "14:00–16:00 today" relative to the reading's own local date. */
export function describeWindow(window: CleanerWindow, observedAt: string): string {
  const day = window.start.slice(0, 10) === observedAt.slice(0, 10) ? 'today' : 'tomorrow';
  return `${formatLocalTime(window.start)}–${formatLocalTime(window.end)} ${day}`;
}

function hourOf(localTime: string): number {
  return Number(formatLocalTime(localTime).slice(0, 2));
}

const WINDOW_HOURS = 2;
const DAYLIGHT_START = 7;
const DAYLIGHT_END = 20;

/**
 * Finds the 2-hour daytime stretch in the forecast with the lowest average AQI. Only returned when
 * it is meaningfully better than now (lower category, or at least 15% lower), so we don't suggest
 * reshuffling a day for noise-level differences.
 */
export function findCleanerWindow(
  hourly: readonly HourlyPoint[],
  currentAqi: number | null,
): CleanerWindow | null {
  if (currentAqi === null) return null;
  const currentCategory = categorizeAqi(currentAqi);
  let best: CleanerWindow | null = null;

  for (let i = 0; i + WINDOW_HOURS <= hourly.length; i += 1) {
    const slice = hourly.slice(i, i + WINDOW_HOURS);
    const first = slice[0]!;
    const last = slice[slice.length - 1]!;
    const values = slice.map((point) => point.usAqi);
    if (values.some((value) => value === null)) continue;
    const hours = slice.map((point) => hourOf(point.time));
    if (hours.some((hour) => hour < DAYLIGHT_START || hour >= DAYLIGHT_END)) continue;

    const averageAqi = Math.round(
      (values as number[]).reduce((sum, value) => sum + value, 0) / values.length,
    );
    if (!best || averageAqi < best.averageAqi) {
      const category = categorizeAqi(averageAqi)!;
      const endHour = String(hourOf(last.time) + 1).padStart(2, '0');
      best = {
        start: first.time,
        end: `${last.time.slice(0, 11)}${endHour}:00`,
        averageAqi,
        category,
      };
    }
  }

  if (!best || !currentCategory) return null;
  const meaningfullyBetter =
    best.category.level < currentCategory.level || best.averageAqi <= currentAqi * 0.85;
  return meaningfullyBetter ? best : null;
}
