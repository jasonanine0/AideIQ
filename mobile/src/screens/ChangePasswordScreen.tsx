import { useState } from "react";
import { Text, View } from "react-native";
import { ApiError } from "../api/client";
import { useSignedIn } from "../auth/session";
import { color, space, type } from "../theme";
import { Button, Field, Input, Notice, Screen, Title } from "../ui";

const MIN_LENGTH = 12;

export function ChangePasswordScreen({ onDone }: { onDone: () => void }) {
  const { api, handleAuthError } = useSignedIn();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState(false);

  const save = async () => {
    setError(undefined);
    if (next.length < MIN_LENGTH) return setError(`The new password needs at least ${MIN_LENGTH} characters. A short phrase works well.`);
    if (next !== again) return setError("The two new passwords don't match.");
    if (next === current) return setError("Pick a password you haven't used here before.");
    setBusy(true);
    try {
      await api.changePassword(current, next);
      setDone(true);
    } catch (e) {
      if (!handleAuthError(e) || (e instanceof ApiError && e.code === "bad_credentials")) {
        setError(e instanceof ApiError ? e.message : "Couldn't change your password. Try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Screen>
        <Title>Password changed</Title>
        <Text style={[type.body, { color: color.inkMuted, marginBottom: space.xl }]}>Use your new password next time you sign in.</Text>
        <Button label="Done" onPress={onDone} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title sub={`At least ${MIN_LENGTH} characters. A short phrase is easier to remember than random letters.`}>Change password</Title>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Field label="Current password">
        <Input value={current} onChangeText={setCurrent} secureTextEntry autoCapitalize="none" autoComplete="current-password" textContentType="password" accessibilityLabel="Current password" />
      </Field>
      <Field label="New password">
        <Input value={next} onChangeText={setNext} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" accessibilityLabel="New password" />
      </Field>
      <Field label="New password again">
        <Input value={again} onChangeText={setAgain} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" accessibilityLabel="New password again" />
      </Field>
      <View style={{ marginTop: space.sm }}>
        <Button label="Change password" onPress={() => void save()} busy={busy} />
      </View>
    </Screen>
  );
}
