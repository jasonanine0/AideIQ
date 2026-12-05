// Checks a staff member's phone is at their house. Like a time clock geofence, this keeps
// honest people honest; a determined person can fake a phone's location, so it works
// alongside the shift window, not instead of it. The location is checked and dropped,
// never stored.

export const LOCATION_HEADER = "x-aideiq-location";

// A fix less precise than this can't tell the house from the street around it.
export const WORST_ACCURACY_M = 500;
// Up to this much of the phone's own uncertainty is forgiven, so a fix that drifts a
// little past the line inside the house still counts.
const ACCURACY_SLACK_M = 100;

export type Fix = { lat: number; lng: number; accuracy: number };

// "lat,lng,accuracy" as the app sends it.
export function parseFix(header: string | undefined): Fix | null {
  if (!header) return null;
  const parts = header.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [lat, lng, accuracy] = parts as [number, number, number];
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180 || accuracy < 0) return null;
  return { lat, lng, accuracy };
}

// Great circle distance in meters.
export function distanceM(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

export type Verdict = { ok: true } | { ok: false; reason: "location_needed" | "location_unclear" | "off_site"; distanceM?: number };

export function checkFix(fix: Fix | null, house: { lat: number; lng: number; radiusM: number }): Verdict {
  if (!fix) return { ok: false, reason: "location_needed" };
  if (fix.accuracy > WORST_ACCURACY_M) return { ok: false, reason: "location_unclear" };
  const d = distanceM(fix.lat, fix.lng, house.lat, house.lng);
  if (d - Math.min(fix.accuracy, ACCURACY_SLACK_M) <= house.radiusM) return { ok: true };
  return { ok: false, reason: "off_site", distanceM: Math.round(d) };
}

export function farAway(m: number): string {
  if (m < 1000) return `about ${Math.round(m / 10) * 10} meters`;
  const miles = m / 1609.34;
  return miles < 10 ? `about ${miles.toFixed(1)} miles` : `about ${Math.round(miles)} miles`;
}
