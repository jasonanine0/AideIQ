import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CalendarPlus, UserPlus } from "lucide-react-native";
import { useEffect, useLayoutEffect, useState } from "react";
import { BackHandler, Platform, Text, View } from "react-native";
import { ApiError } from "../api/client";
import type { NewStaffAccount } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { SupervisorRoutes } from "../navigation";
import { checkNewStaff } from "../staff/newStaff";
import { color, radius, space, type } from "../theme";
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

  // While the password is on screen, the only ways out are the buttons, so a stray swipe
  // or back tap can't lose it before it's been written down.
  useLayoutEffect(() => {
    // headerLeft is what hides the back link on the web build; the other two cover phones.
    navigation.setOptions({
      gestureEnabled: !created,
      headerBackVisible: !created,
      headerLeft: created ? () => null : undefined,
      title: created ? "New account" : "Add staff",
    });
  }, [navigation, created]);
  // Android's back button too.
  useEffect(() => {
    if (!created) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [created]);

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
    const first = created.staff.display_name.split(" ")[0];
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
        <View style={{ borderWidth: 1, borderColor: color.brandEdge, backgroundColor: color.brandTint, borderRadius: radius.lg, padding: space.lg, marginBottom: space.lg }}>
          <Text style={type.small}>Temporary password</Text>
          <Text
            selectable
            accessibilityLabel={`Temporary password: ${created.temporary_password.split("").join(" ")}`}
            style={{
              fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
              fontSize: 22,
              lineHeight: 30,
              letterSpacing: 1,
              color: color.ink,
              marginTop: space.xs,
            }}
          >
            {created.temporary_password}
          </Text>
        </View>
        <Notice tone="warning" title="This is the only time it's shown">
          {`Hand it to ${first} in person, not by text or email. Once you leave this screen it can't be shown again. ${first} can change it from the app after signing in.`}
        </Notice>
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
