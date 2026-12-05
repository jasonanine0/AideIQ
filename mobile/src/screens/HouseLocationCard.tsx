import { MapPin } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { ApiError } from "../api/client";
import type { House } from "../api/types";
import { LocationDenied, freshFix } from "../auth/location";
import { useSignedIn } from "../auth/session";
import { color, space, type } from "../theme";
import { Badge, Button, Choice, Notice, Section } from "../ui";

const RADII = [
  { label: "100 m", value: "100" },
  { label: "150 m", value: "150" },
  { label: "300 m", value: "300" },
];

// Supervisors set the house's location standing inside it. Staff then have to be within
// the chosen distance, on shift, to use the app.
export function HouseLocationCard() {
  const { api, handleAuthError } = useSignedIn();
  const [house, setHouse] = useState<House>();
  const [radius, setRadius] = useState("150");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    api.house().then((h) => {
      setHouse(h);
      setRadius(String(h.radius_m));
    }).catch((e) => void handleAuthError(e));
  }, [api, handleAuthError]);

  const setHere = async () => {
    setError(undefined);
    setBusy(true);
    try {
      const fix = await freshFix();
      if (fix.accuracy > 100) {
        setError(`Your phone is only sure within ${Math.round(fix.accuracy)} m. Stand inside the house near a window, then try again.`);
        return;
      }
      setHouse(await api.setHouseLocation(fix.lat, fix.lng, fix.accuracy, Number(radius)));
    } catch (e) {
      if (e instanceof LocationDenied) setError("Turn on location for AideIQ in Settings, then try again.");
      else if (!handleAuthError(e)) setError(e instanceof ApiError ? e.message : "Couldn't read your location. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true);
    try {
      setHouse(await api.clearHouseLocation());
    } catch (e) {
      if (!handleAuthError(e)) setError("Couldn't turn the check off. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!house) return null;
  const on = house.latitude !== null;

  return (
    <Section
      title="House location"
      icon={MapPin}
      description={`Staff can only use AideIQ at ${house.name} during their shift. Set it standing inside the house.`}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, marginBottom: space.lg }}>
        {on ? <Badge label={`On, within ${house.radius_m} m`} tone="success" /> : <Badge label="Off" tone="neutral" />}
        {on ? <Text style={type.small}>Staff anywhere else are kept out.</Text> : <Text style={type.small}>Staff can sign in from anywhere on shift.</Text>}
      </View>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Text style={[type.label, { marginBottom: space.sm }]}>How close they need to be</Text>
      <Choice options={RADII} value={radius} onChange={setRadius} />
      <View style={{ gap: space.sm, marginTop: space.lg }}>
        <Button label={on ? "Reset to where I'm standing" : "Set to where I'm standing"} icon={MapPin} kind={on ? "secondary" : "primary"} onPress={() => void setHere()} busy={busy} />
        {on ? <Button label="Turn location check off" kind="quiet" onPress={() => void turnOff()} disabled={busy} /> : null}
      </View>
      <Text style={[type.small, { marginTop: space.md, color: color.inkMuted }]}>
        Staff locations are checked when they use the app and never stored.
      </Text>
    </Section>
  );
}
