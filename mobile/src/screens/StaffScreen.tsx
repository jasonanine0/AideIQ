import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { User, UserPlus, Users } from "lucide-react-native";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { ApiError } from "../api/client";
import type { StaffMember } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { SupervisorRoutes } from "../navigation";
import { color, space, type } from "../theme";
import { Button, List, Notice, Row, Screen, Title } from "../ui";

// The staff accounts in the supervisor's house, and the way to add one.
export function StaffScreen({ navigation }: NativeStackScreenProps<SupervisorRoutes, "Staff">) {
  const { api, me, handleAuthError } = useSignedIn();
  const [staff, setStaff] = useState<StaffMember[]>();
  const [error, setError] = useState<string>();

  // Reload on return from adding someone.
  useFocusEffect(
    useCallback(() => {
      // Removed accounts stay on the server for older reports, but there's nothing to do with them here.
      api.staff().then((all) => {
        setStaff(all.filter((s) => s.active));
        setError(undefined);
      }).catch((e) => {
        if (!handleAuthError(e)) setError(e instanceof ApiError ? e.message : "Couldn't load your staff list.");
      });
    }, [api, handleAuthError]),
  );

  const footer = me.password_sign_in ? (
    <Button label="Add a staff member" icon={UserPlus} onPress={() => navigation.navigate("AddStaff")} />
  ) : undefined;

  return (
    <Screen footer={footer}>
      <Title sub={`Everyone with a staff account in ${me.house_name}.`}>Staff accounts</Title>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {!me.password_sign_in ? (
        <Notice tone="info">Your agency signs in with Microsoft, so new staff are added in Microsoft 365.</Notice>
      ) : null}

      {staff && staff.length === 0 ? (
        <View style={{ alignItems: "center", paddingVertical: space.xl }}>
          <Users size={28} color={color.inkFaint} />
          <Text style={[type.label, { marginTop: space.sm }]}>No staff accounts yet</Text>
          <Text style={[type.hint, { textAlign: "center", marginTop: 2 }]}>Add one, then give them a shift so they can sign in.</Text>
        </View>
      ) : null}

      {staff && staff.length > 0 ? (
        <List>
          {staff.map((s, i) => (
            <Row
              key={s.id}
              icon={User}
              last={i === staff.length - 1}
              title={s.display_name}
              detail={s.email ?? "No email sign in"}
              // A shift is what a supervisor does with an account day to day.
              onPress={() => navigation.navigate("Shift", { userId: s.id })}
            />
          ))}
        </List>
      ) : null}
    </Screen>
  );
}
