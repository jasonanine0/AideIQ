import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CalendarPlus, UserPlus } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";
import { ApiError } from "../api/client";
import type { NewStaffAccount } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { SupervisorRoutes } from "../navigation";
import { checkNewStaff } from "../staff/newStaff";
import { TemporaryPassword, firstName, useNoWayBack } from "../staff/TemporaryPassword";
import { space, type } from "../theme";
import { Button, Field, Input, Notice, Screen, Title } from "../ui";

// Adds a staff account to the supervisor's house and shows its temporary password, once.
// The server keeps only a hash, so once this screen closes nobody can see it again.
export function AddStaffScreen({ navigation }: NativeStackScreenProps<SupervisorRoutes, "AddStaff">) {
  const { api, me, handleAuthError } = useSignedIn();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [created, setCreated] = useState<NewStaffAccount>();

  useNoWayBack(navigation, !!created, { showing: "New account", normal: "Add staff" });

  const add = async () => {
    setError(undefined);
    const checked = checkNewStaff(name, email);
    if ("error" in checked) return setError(checked.error);
    setBusy(true);
    try {
      setCreated(await api.addStaff(checked.display_name, checked.email));
    } catch (e) {
      if (!handleAuthError(e)) setError(e instanceof ApiError ? e.message : "Couldn't add the account. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    const first = firstName(created.staff.display_name);
    return (
      <Screen
        footer={
          <View style={{ gap: space.sm }}>
            <Button
              label={`Add a shift for ${first}`}
              icon={CalendarPlus}
              onPress={() => navigation.replace("Shift", { userId: created.staff.id })}
            />
            <Button kind="secondary" label="Done" onPress={() => navigation.goBack()} />
          </View>
        }
      >
        <Title sub={`${created.staff.display_name} can sign in with ${created.staff.email} and this temporary password.`}>
          Account added
        </Title>
        <TemporaryPassword password={created.temporary_password} firstName={first} />
        <Notice tone="info">
          {`${first} can only sign in during a shift you've added.`}
        </Notice>
      </Screen>
    );
  }

  return (
    <Screen footer={<Button label="Add account" icon={UserPlus} onPress={() => void add()} busy={busy} />}>
      <Title sub={`A staff account for ${me.house_name}. You'll get a temporary password to hand over.`}>Add staff</Title>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Field label="Full name" hint="As it should appear on reports.">
        <Input value={name} onChangeText={setName} autoCapitalize="words" autoComplete="off" accessibilityLabel="Full name" />
      </Field>
      <Field label="Work email" hint="They sign in with this. Each person needs their own.">
        <Input
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="off"
          accessibilityLabel="Work email"
          onSubmitEditing={() => void add()}
        />
      </Field>
      <Text style={type.hint}>Supervisor accounts are set up by AideIQ, not from the app.</Text>
    </Screen>
  );
}
