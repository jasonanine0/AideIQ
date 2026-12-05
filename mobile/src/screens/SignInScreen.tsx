import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { ApiError, devAuth } from "../api/client";
import type { DemoUser } from "../api/types";
import { useSession } from "../auth/session";
import { color, space, type } from "../theme";
import { List, Loading, Notice, Row, Screen, Title } from "../ui";

const REASONS = {
  idle: "You were signed out after 5 minutes without activity.",
  expired: "Your session ended. Sign in again.",
  off_shift: "You can only use AideIQ during your scheduled shift.",
} as const;

// Microsoft Entra sign in replaces this screen before real client data is used.
// Until then the app only signs in demo users from a backend running in dev mode.
export function SignInScreen({ reason }: { reason?: keyof typeof REASONS }) {
  const { signIn } = useSession();
  const [users, setUsers] = useState<DemoUser[] | null>(null);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState<string>();

  useEffect(() => {
    devAuth
      .users()
      .then(setUsers)
      .catch((e) =>
        setError(
          e instanceof ApiError && e.status === 404
            ? "This server only accepts Microsoft sign in, which this build of the app does not include yet."
            : e instanceof ApiError
              ? e.message
              : "Can't reach AideIQ.",
        ),
      );
  }, []);

  if (!users && !error) return <Loading />;

  return (
    <Screen>
      <View style={{ marginBottom: space.xxl }}>
        <Text style={{ fontSize: 22, fontWeight: "700", color: color.brand, letterSpacing: 0.2 }}>AideIQ</Text>
        <Text style={type.hint}>Incident reporting</Text>
      </View>

      <Title sub="Demo mode. Every person and client here is made up.">Sign in</Title>

      {reason ? <Notice tone={reason === "off_shift" ? "warning" : "info"}>{REASONS[reason]}</Notice> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}

      {users ? (
        <List>
          {users.map((u, i) => (
            <Row
              key={u.id}
              last={i === users.length - 1}
              title={u.display_name}
              detail={u.role === "staff" ? "Direct support professional" : "Supervisor"}
              meta={pending === u.id ? "Signing in…" : undefined}
              onPress={async () => {
                setPending(u.id);
                setError(undefined);
                try {
                  await signIn(await devAuth.token(u.id));
                } catch (e) {
                  setError(e instanceof ApiError ? e.message : "Sign in failed.");
                } finally {
                  setPending(undefined);
                }
              }}
            />
          ))}
        </List>
      ) : null}
    </Screen>
  );
}
