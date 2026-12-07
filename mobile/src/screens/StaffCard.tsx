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
  const [active, setActive] = useState<number>();

  useFocusEffect(
    useCallback(() => {
      api.staff().then((s) => setActive(s.filter((m) => m.active).length)).catch((e) => void handleAuthError(e));
    }, [api, handleAuthError]),
  );

  if (active === undefined) return null;
  return (
    <Section title="Staff accounts" icon={Users} description="Add new staff and hand over their first password.">
      <Text style={[type.body, { marginBottom: space.lg }]}>{staffCount(active)}</Text>
      <Button kind="secondary" icon={Users} label="Manage staff" onPress={() => navigation.navigate("Staff")} />
    </Section>
  );
}
