import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CalendarPlus, KeyRound, LockOpen } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { ApiError } from "../api/client";
import type { NewStaffAccount, StaffMember } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { SupervisorRoutes } from "../navigation";
import { TemporaryPassword, firstName, useNoWayBack } from "../staff/TemporaryPassword";
import { space } from "../theme";
import { Button, Notice, Screen, Section, Title } from "../ui";

// One staff account: give them a shift, lift a lock, or reset a forgotten password.
// Unlocking keeps their password. Resetting replaces it and shows the new one once.
export function StaffMemberScreen({ navigation, route }: NativeStackScreenProps<SupervisorRoutes, "StaffMember">) {
  const { api, me, handleAuthError } = useSignedIn();
  const [staff, setStaff] = useState<StaffMember>(route.params.staff);
  const [busy, setBusy] = useState<"unlock" | "reset">();
  const [error, setError] = useState<string>();
  const [unlocked, setUnlocked] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [reset, setReset] = useState<NewStaffAccount>();
  const first = firstName(staff.display_name);

  useNoWayBack(navigation, !!reset, { showing: "New password", normal: "Staff account" });

  const explain = (e: unknown, fallback: string) => {
    if (!handleAuthError(e)) setError(e instanceof ApiError ? e.message : fallback);
  };

  const unlock = async () => {
    setError(undefined);
    setBusy("unlock");
    try {
      setStaff(await api.unlockStaff(staff.id));
      setUnlocked(true);
    } catch (e) {
      explain(e, "Couldn't unlock the account. Try again.");
    } finally {
      setBusy(undefined);
    }
  };

  // Two taps, since the old password stops working at once.
  const resetPassword = async () => {
    setError(undefined);
    if (!confirmReset) return setConfirmReset(true);
    setBusy("reset");
    try {
      setReset(await api.resetStaffPassword(staff.id));
    } catch (e) {
      setConfirmReset(false);
      explain(e, "Couldn't reset the password. Try again.");
    } finally {
      setBusy(undefined);
    }
  };

  if (reset) {
    return (
      <Screen footer={<Button label="Done" onPress={() => navigation.goBack()} />}>
        <Title sub={`${staff.display_name} can sign in with ${staff.email} and this temporary password. The old one no longer works.`}>
          Password reset
        </Title>
        <TemporaryPassword password={reset.temporary_password} firstName={first} />
      </Screen>
    );
  }

  const passwordsHere = me.password_sign_in && staff.email !== null;

  return (
    <Screen>
      <Title sub={staff.email ?? "No email sign in"}>{staff.display_name}</Title>
      {error ? <Notice tone="danger">{error}</Notice> : null}

      {staff.locked ? (
        <Notice tone="warning" title="Locked out">
          {`${first} typed a wrong password too many times. The lock lifts by itself after 15 minutes, or you can unlock it now. If ${first} has forgotten the password, reset it instead.`}
        </Notice>
      ) : null}
      {unlocked ? <Notice tone="success">{`Unlocked. ${first} can sign in now with the same password.`}</Notice> : null}

      <View style={{ gap: space.sm, marginBottom: space.lg }}>
        {staff.locked && passwordsHere ? (
          <Button label={`Unlock ${first}'s account`} icon={LockOpen} busy={busy === "unlock"} onPress={() => void unlock()} />
        ) : null}
        <Button
          kind="secondary"
          label={`Add a shift for ${first}`}
          icon={CalendarPlus}
          onPress={() => navigation.navigate("Shift", { userId: staff.id })}
        />
      </View>

      {passwordsHere ? (
        <Section title="Forgotten password" icon={KeyRound} description={`Gives ${first} a new temporary password to sign in with. The old one stops working straight away.`}>
          <Button
            kind={confirmReset ? "danger" : "secondary"}
            label={confirmReset ? "Tap again to reset the password" : "Reset password"}
            busy={busy === "reset"}
            onPress={() => void resetPassword()}
          />
        </Section>
      ) : null}
      {!me.password_sign_in ? (
        <Notice tone="info">Your agency signs in with Microsoft, so passwords and locks are managed in Microsoft 365.</Notice>
      ) : null}
    </Screen>
  );
}
