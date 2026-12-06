import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { CalendarClock } from "lucide-react-native";
import { useCallback, useState } from "react";
import { Text } from "react-native";
import type { Shift } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { SupervisorRoutes } from "../navigation";
import { onNow } from "../shifts/times";
import { space, type } from "../theme";
import { Button, Section } from "../ui";

// Who is on now, at a glance from the review list, and the way into the shift screen.
export function ShiftsCard() {
  const { api, handleAuthError } = useSignedIn();
  const navigation = useNavigation<NativeStackNavigationProp<SupervisorRoutes>>();
  const [shifts, setShifts] = useState<Shift[]>();

  useFocusEffect(
    useCallback(() => {
      api.shifts(1).then(setShifts).catch((e) => void handleAuthError(e));
    }, [api, handleAuthError]),
  );

  if (!shifts) return null;
  const on = [...new Set(shifts.filter((s) => onNow(s)).map((s) => s.display_name))];

  return (
    <Section title="Staff shifts" icon={CalendarClock} description="Staff can only sign in during a shift you've added.">
      <Text style={[type.body, { marginBottom: space.lg }]}>
        {on.length ? `On now: ${on.join(", ")}` : "Nobody is on shift right now."}
      </Text>
      <Button kind="secondary" icon={CalendarClock} label="Manage shifts" onPress={() => navigation.navigate("Shifts")} />
    </Section>
  );
}
