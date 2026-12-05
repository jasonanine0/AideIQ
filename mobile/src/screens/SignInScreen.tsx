import { useEffect, useRef, useState } from "react";
import { Text, View, type TextInputInstance } from "react-native";
import { ApiError, auth, devAuth } from "../api/client";
import type { DemoUser } from "../api/types";
import { useSession } from "../auth/session";
import { color, radius, space, type } from "../theme";
import { Button, Field, Input, List, Notice, Row, Screen } from "../ui";

const REASONS = {
  idle: "You were signed out after 5 minutes without activity.",
  expired: "Your session ended. Sign in again.",
  off_shift: "You can only use AideIQ during your scheduled shift.",
} as const;

// Only offered by a server running in dev mode, whose accounts are all made up.
const DEMO_PASSWORD = "aideiq-demo-2026";

export function SignInScreen({ reason }: { reason?: keyof typeof REASONS }) {
  const { signIn } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [demo, setDemo] = useState<DemoUser[]>([]);
  const passwordBox = useRef<TextInputInstance>(null);

  useEffect(() => {
    devAuth.users().then(setDemo).catch(() => setDemo([]));
  }, []);

  const submit = async (e = email, p = password) => {
    setError(undefined);
    if (!e.trim() || !p) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    try {
      await signIn(await auth.login(e.trim(), p));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't sign in. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, marginTop: space.xl, marginBottom: space.xxl }}>
        <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: color.brand, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: "#fff", fontSize: 22, fontWeight: "800" }}>A</Text>
        </View>
        <View>
          <Text style={{ fontSize: 22, fontWeight: "700", color: color.ink }}>AideIQ</Text>
          <Text style={type.hint}>Incident reporting</Text>
        </View>
      </View>

      <Text style={[type.title, { marginBottom: space.xl }]} accessibilityRole="header">
        Sign in
      </Text>

      {reason ? <Notice tone={reason === "off_shift" ? "warning" : "info"}>{REASONS[reason]}</Notice> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}

      <Field label="Work email">
        <Input
          value={email}
          onChangeText={setEmail}
          placeholder="name@agency.org"
          accessibilityLabel="Work email"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          textContentType="username"
          returnKeyType="next"
          onSubmitEditing={() => passwordBox.current?.focus()}
        />
      </Field>
      <Field label="Password">
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Input
            ref={passwordBox}
            style={{ flex: 1, minWidth: 0 }}
            value={password}
            onChangeText={setPassword}
            accessibilityLabel="Password"
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
          />
          <Button label={showPassword ? "Hide" : "Show"} kind="secondary" onPress={() => setShowPassword((v) => !v)} />
        </View>
      </Field>

      <View style={{ marginTop: space.sm }}>
        <Button label="Sign in" onPress={() => void submit()} busy={busy} />
      </View>
      <Text style={[type.hint, { marginTop: space.lg, textAlign: "center" }]}>
        Forgot your password? Ask your supervisor to reset it.
      </Text>

      {demo.length > 0 ? (
        <View style={{ marginTop: space.xxl }}>
          <Text style={[type.heading, { marginBottom: space.xs }]}>Demo accounts</Text>
          <Text style={[type.hint, { marginBottom: space.md }]}>Every person and client here is made up. Tap one to sign in.</Text>
          <List>
            {demo
              .filter((u) => u.email)
              .map((u, i, all) => (
                <Row
                  key={u.id}
                  last={i === all.length - 1}
                  title={u.display_name}
                  detail={`${u.role === "staff" ? "Direct support professional" : "Supervisor"}  ·  ${u.email}`}
                  onPress={() => {
                    setEmail(u.email!);
                    setPassword(DEMO_PASSWORD);
                    void submit(u.email!, DEMO_PASSWORD);
                  }}
                />
              ))}
          </List>
          <Text style={[type.small, { marginTop: space.sm }]}>Demo password: {DEMO_PASSWORD}</Text>
        </View>
      ) : null}
    </Screen>
  );
}
