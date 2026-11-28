import type { CleanerWindow, Recommendation, RecommendationLink, UserContext } from './types.ts';

export type MapsTravelMode = 'transit' | 'walking' | 'bicycling' | 'driving';

/** Google Maps URLs (keyless): opens directions from the user's area with a travel mode preset. */
export function mapsDirectionsUrl(origin: string, mode: MapsTravelMode): string {
  const params = new URLSearchParams({ api: '1', origin, travelmode: mode });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/** Google Maps URLs (keyless): a place search such as "indoor play area near Delhi". */
export function mapsSearchUrl(query: string, near: string): string {
  const params = new URLSearchParams({ api: '1', query: `${query} near ${near}` });
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

/** `2026-11-28T13:00` → `20261128T130000` (local wall-clock time, interpreted with `ctz`). */
export function toCalendarStamp(localTime: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(localTime);
  return match ? `${match[1]}${match[2]}${match[3]}T${match[4]}${match[5]}00` : null;
}

/** Google Calendar event template (keyless): pre-fills an event the user can choose to save. */
export function calendarEventUrl(event: {
  title: string;
  details: string;
  start: string;
  end: string;
  timezone: string;
}): string | null {
  const start = toCalendarStamp(event.start);
  const end = toCalendarStamp(event.end);
  if (!start || !end) return null;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    details: event.details,
    dates: `${start}/${end}`,
    ctz: event.timezone,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

const DIRECTIONS: Partial<Record<string, { mode: MapsTravelMode; label: string }>> = {
  'commute-transit': { mode: 'transit', label: 'Plan a transit route in Google Maps' },
  'commute-shared': { mode: 'transit', label: 'Compare transit options in Google Maps' },
  'commute-car': { mode: 'transit', label: 'See transit alternatives in Google Maps' },
  'commute-taxi': { mode: 'transit', label: 'See transit alternatives in Google Maps' },
  'commute-active': { mode: 'walking', label: 'Find a route in Google Maps' },
};

const SEARCHES: Partial<Record<string, { query: string; label: string }>> = {
  'family-children': { query: 'indoor play area', label: 'Find indoor play spaces in Google Maps' },
  'activity-exercise': { query: 'indoor gym', label: 'Find indoor exercise spaces in Google Maps' },
};

const WINDOW_ITEMS = new Set(['timing-window', 'timing-shift', 'commute-remote']);

/**
 * Adds optional Google Maps and Google Calendar links to recommendations where they help the user
 * act on the advice. Links are only added when they can be specific (a location or a forecast
 * window is known).
 */
export function attachGoogleLinks(
  items: Recommendation[],
  context: UserContext,
  window: CleanerWindow | null,
  timezone: string | null,
): Recommendation[] {
  const location = context.location;
  return items.map((item) => {
    const links: RecommendationLink[] = [];
    const directions = DIRECTIONS[item.id];
    if (location && directions) {
      const mode =
        item.id === 'commute-active' && context.commute === 'cycle' ? 'bicycling' : directions.mode;
      links.push({ kind: 'maps', label: directions.label, url: mapsDirectionsUrl(location, mode) });
    }
    const search = SEARCHES[item.id];
    if (location && search && (item.id !== 'activity-exercise' || item.title.includes('indoors'))) {
      links.push({ kind: 'maps', label: search.label, url: mapsSearchUrl(search.query, location) });
    }
    if (window && timezone && WINDOW_ITEMS.has(item.id) && item.basis.includes('estimate')) {
      const url = calendarEventUrl({
        title: 'Cleaner-air window (BreatheWise)',
        details: `Forecast suggests lower pollution around this time${location ? ` in ${location}` : ''}. Forecasts are estimates; recheck before heading out.`,
        start: window.start,
        end: window.end,
        timezone,
      });
      if (url) links.push({ kind: 'calendar', label: 'Add this window to Google Calendar', url });
    }
    return links.length > 0 ? { ...item, links } : item;
  });
}
