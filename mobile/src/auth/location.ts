import { Accuracy, getCurrentPositionAsync, requestForegroundPermissionsAsync } from "expo-location";
import { Platform } from "react-native";

// Sends the phone's location to the server only when the house asks for it (the server
// answers "location_needed" the first time). Supervisors, and houses with no location set,
// never see a location prompt. Nothing is kept on the phone beyond the last two minutes.

export const LOCATION_HEADER = "X-AideIQ-Location";
const FRESH_MS = 2 * 60_000;

let needed = false;
let last: { header: string; at: number } | null = null;

// Answers that a fresh reading might fix: none sent yet, too rough, or an older reading
// taken before the person walked in.
export const LOCATION_CODES = new Set(["location_needed", "location_unclear", "off_site"]);

export class LocationDenied extends Error {}

// Asks for permission if needed, then takes a fresh reading.
export async function freshFix(): Promise<{ lat: number; lng: number; accuracy: number }> {
  const permission = await requestForegroundPermissionsAsync();
  if (!permission.granted) throw new LocationDenied("Location is off for AideIQ.");
  const coords = Platform.OS === "web" ? await browserFix() : (await getCurrentPositionAsync({ accuracy: Accuracy.High })).coords;
  const fix = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy ?? 9999 };
  last = { header: `${fix.lat.toFixed(6)},${fix.lng.toFixed(6)},${Math.round(fix.accuracy)}`, at: Date.now() };
  return fix;
}

// Headers to add to a request: none until the server has asked once.
export async function locationHeaders(force = false): Promise<Record<string, string>> {
  if (force) needed = true;
  if (!needed) return {};
  if (force || !last || Date.now() - last.at > FRESH_MS) await freshFix();
  return last ? { [LOCATION_HEADER]: last.header } : {};
}

export function forgetLocation() {
  needed = false;
  last = null;
}

// Expo's web version accepts a cached position of any age, so someone who signed in at the
// house could carry that reading home. In a browser, always ask for a fresh one.
function browserFix(): Promise<{ latitude: number; longitude: number; accuracy: number | null }> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(e.code === e.PERMISSION_DENIED ? new LocationDenied("Location is off for AideIQ.") : e),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    ),
  );
}
