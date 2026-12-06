import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CalendarClock, CalendarPlus, Clock } from "lucide-react-native";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { ApiError } from "../api/client";
import type { Shift } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { SupervisorRoutes } from "../navigation";
import { byDay, onNow, shiftHours } from "../shifts/times";
import { color, space, type } from "../theme";
import { Badge, Button, List, Notice, Row, Screen, Title } from "../ui";

// Two weeks is what a supervisor plans against; the API allows asking for more.
const DAYS = 14;

export function ShiftsScreen({ navigation }: NativeStackScreenProps<SupervisorRoutes, "Shifts">) {
  const { api, me, handleAuthError } = useSignedIn();
  const [shifts, setShifts] = useState<Shift[]>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      setShifts(await api.shifts(DAYS));
      setError(undefined);
    } catch (e) {
      if (!handleAuthError(e)) setError(e instanceof ApiError ? e.message : "Couldn't load shifts.");
    }
  }, [api, handleAuthError]);

  // Reload on return from the add or edit screen.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const groups = byDay(shifts ?? []);

  return (
    <Screen footer={<Button label="Add a shift" icon={CalendarPlus} onPress={() => navigation.navigate("Shift", {})} />}>
      <Title sub={`${me.house_name}, the next ${DAYS} days. Staff can only sign in during a shift.`}>Staff shifts</Title>
      {error ? <Notice tone="danger">{error}</Notice> : null}

      {shifts && shifts.length === 0 ? (
        <View style={{ alignItems: "center", paddingVertical: space.xl }}>
          <CalendarClock size={28} color={color.inkFaint} />
          <Text style={[type.label, { marginTop: space.sm }]}>No shifts coming up</Text>
          <Text style={[type.hint, { textAlign: "center", marginTop: 2 }]}>Add one so staff can sign in.</Text>
        </View>
      ) : null}

      {groups.map((g) => (
        <View key={g.day}>
          <Text style={[type.heading, { marginBottom: space.md }]}>{g.day}</Text>
          <List>
            {g.shifts.map((s, i) => (
              <Row
                key={s.id}
                icon={Clock}
                last={i === g.shifts.length - 1}
                title={s.display_name}
                detail={shiftHours(s)}
                badges={onNow(s) ? <Badge label="On now" tone="success" /> : undefined}
                onPress={() => navigation.navigate("Shift", { shift: s })}
              />
            ))}
          </List>
        </View>
      ))}
    </Screen>
  );
}
