import { useEffect, useRef, useState } from "react";
import { Text, View, type TextInputInstance } from "react-native";
import { ApiError, auth, devAuth } from "../api/client";
import type { DemoUser, HouseChoice, Login } from "../api/types";
import { asksWhichHouse, noShiftAt, tokenForHouse } from "../auth/houses";
import { HousePicker } from "../auth/HousePicker";
import { useSession } from "../auth/session";
import { color, font, radius, space, type } from "../theme";
import { LogIn, ShieldCheck, UserRound } from "lucide-react-native";
import { Button, Field, Input, List, Notice, Row, Screen } from "../ui";
import { VoiceToText } from "../ui/voice";

const REASONS = {
  idle: "You were signed out after 5 minutes without activity.",
  expired: "Your session ended. Sign in again.",
  off_shift: "You can only use AideIQ during your scheduled shift.",
  off_site: "You were signed out because you left the house. AideIQ only works on site.",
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
  // Set once the password is right, for staff who cover more than one house: they pick one next.
  const [picking, setPicking] = useState<{ login: Login; email: string; password: string }>();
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
      const login = await auth.login(e.trim(), p);
      if (asksWhichHouse(login)) setPicking({ login, email: e.trim(), password: p });
      else await signIn(login.token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't sign in. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const pickHouse = async (house: HouseChoice): Promise<string | undefined> => {
    if (!picking) return undefined;
    try {
      const token = await tokenForHouse(picking.login, house, (id) => auth.login(picking.email, picking.password, id));
      await signIn(token, { throwOffShift: true });
      return undefined;
    } catch (err) {
      if (err instanceof ApiError && err.code === "off_shift") return noShiftAt(house);
      return err instanceof ApiError ? err.message : "Couldn't sign in. Try again.";
    }
  };

  return (
    <Screen>
      <View style={{ backgroundColor: color.night, borderRadius: radius.xl, padding: space.xl, marginBottom: space.xl, gap: space.lg }}>
        <Text style={{ fontFamily: font.display, fontSize: 20, lineHeight: 26, color: color.onNight }}>AideIQ</Text>
        <VoiceToText height={40} />
        <Text style={[type.title, { fontSize: 24, lineHeight: 29, color: color.onNight }]}>Incident reports for the people who were there.</Text>
      </View>

      {picking ? (
        <HousePicker
          houses={picking.login.residences}
          homeId={picking.login.residence_id}
          onPick={pickHouse}
          onBack={() => setPicking(undefined)}
        />
      ) : (
        <>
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
              <Button label={showPassword ? "Hide" : "Show"} kind="secondary" compact onPress={() => setShowPassword((v) => !v)} />
            </View>
          </Field>

          <View style={{ marginTop: space.sm }}>
            <Button label="Sign in" icon={LogIn} onPress={() => void submit()} busy={busy} />
          </View>
          <Text style={[type.hint, { marginTop: space.lg, textAlign: "center" }]}>
            Forgot your password? Ask your supervisor to reset it.
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: space.md }}>
            <ShieldCheck size={14} color={color.inkMuted} />
            <Text style={type.small}>Reports are encrypted and every access is logged.</Text>
          </View>
        </>
      )}

      {demo.length > 0 && !picking ? (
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
                  icon={u.role === "staff" ? UserRound : ShieldCheck}
                  title={u.display_name}
                  detail={u.email!}
                  meta={u.role === "staff" ? "DSP" : "Supervisor"}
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
