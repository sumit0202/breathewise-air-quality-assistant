export interface Place {
  name: string;
  region: string | null;
  country: string | null;
  countryCode: string | null;
  latitude: number;
  longitude: number;
  /** IANA timezone when the geocoder provides one. */
  timezone: string | null;
}

export const isCoordinate = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;

/** "Delhi, India" → { name: "Delhi", qualifier: "India" }. */
export function splitLocation(location: string): { name: string; qualifier: string } {
  const [name = '', ...rest] = location.split(',');
  return { name: name.trim(), qualifier: rest.join(',').trim() };
}

/** Prefers the place whose region or country matches the text after the comma. */
export function choosePlace(places: Place[], qualifier: string): Place | null {
  if (places.length === 0) return null;
  const wanted = qualifier.trim().toLowerCase();
  if (!wanted) return places[0]!;
  const matches = (value: string | null) => value !== null && value.toLowerCase().includes(wanted);
  return (
    places.find((place) => matches(place.country) || matches(place.region)) ??
    places.find((place) => place.countryCode?.toLowerCase() === wanted) ??
    places[0]!
  );
}
