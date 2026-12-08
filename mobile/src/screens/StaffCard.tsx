import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Users } from "lucide-react-native";
import { useCallback, useState } from "react";
import { Text } from "react-native";
import { useSignedIn } from "../auth/session";
import type { SupervisorRoutes } from "../navigation";
import { staffCount } from "../staff/newStaff";
import { space, type } from "../theme";
import { Button, Section } from "../ui";

// The way into staff accounts from the review list, so a new hire can be added without
// anyone touching the server.
export function StaffCard() {
  const { api, handleAuthError } = useSignedIn();
  const navigation = useNavigation<NativeStackNavigationProp<SupervisorRoutes>>();
  const [counts, setCounts] = useState<{ active: number; locked: number }>();

  useFocusEffect(
    useCallback(() => {
      api.staff().then((s) => {
        const active = s.filter((m) => m.active);
        setCounts({ active: active.length, locked: active.filter((m) => m.locked).length });
      }).catch((e) => void handleAuthError(e));
    }, [api, handleAuthError]),
  );

  if (counts === undefined) return null;
  return (
    <Section title="Staff accounts" icon={Users} description="Add staff, reset a forgotten password or unlock an account.">
      <Text style={[type.body, { marginBottom: space.lg }]}>{staffCount(counts.active, counts.locked)}</Text>
      <Button kind="secondary" icon={Users} label="Manage staff" onPress={() => navigation.navigate("Staff")} />
    </Section>
  );
}
