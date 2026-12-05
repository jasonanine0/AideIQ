import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "../api/client";
import type { Client, Report } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { Routes } from "../navigation";
import { formatWhen } from "../report/questions";
import { color, space, type } from "../theme";
import { Button, Notice, Row, Section, Title } from "../ui";

export function ReportsScreen({ navigation }: NativeStackScreenProps<Routes, "Reports">) {
  const { api, me, handleAuthError, signOut } = useSignedIn();
  const [reports, setReports] = useState<Report[]>();
  const [clients, setClients] = useState<Map<string, Client>>(new Map());
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [r, c] = await Promise.all([api.myReports(), api.clients()]);
      setReports(r);
      setClients(new Map(c.map((x) => [x.id, x])));
      setError(undefined);
    } catch (e) {
      if (!handleAuthError(e)) setError(e instanceof ApiError ? e.message : "Couldn't load your reports.");
    }
  }, [api, handleAuthError]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const returned = reports?.filter((r) => r.status === "returned") ?? [];
  const drafts = reports?.filter((r) => r.status === "draft") ?? [];
  const who = (r: Report) => clients.get(r.client_id)?.initials ?? "Client";
  const what = (r: Report) => r.fields.incident_type ?? "Type not set";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }} edges={["bottom", "left", "right"]}>
      <ScrollView
        contentContainerStyle={{ padding: space.lg, paddingTop: space.xl }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        <View style={{ width: "100%", maxWidth: 560, alignSelf: "center" }}>
          <Title sub={`Signed in as ${me.display_name}`}>Incident reports</Title>

          <View style={{ marginBottom: space.xl }}>
            <Button label="New incident report" onPress={() => navigation.navigate("NewReport")} />
          </View>

          {error ? <Notice tone="danger">{error}</Notice> : null}

          {returned.length > 0 ? (
            <Section title={`Sent back to you (${returned.length})`}>
              {returned.map((r, i) => (
                <Row
                  key={r.id}
                  last={i === returned.length - 1}
                  title={`${who(r)}: ${what(r)}`}
                  detail={r.return_reason ?? undefined}
                  meta={formatWhen(r.updated_at)}
                  onPress={() => navigation.navigate("Report", { id: r.id })}
                />
              ))}
            </Section>
          ) : null}

          {reports ? (
            <Section title="Drafts">
              {drafts.length === 0 ? (
                <Text style={type.hint}>No drafts. Reports you've sent to your supervisor don't show here.</Text>
              ) : (
                drafts.map((r, i) => (
                  <Row
                    key={r.id}
                    last={i === drafts.length - 1}
                    title={`${who(r)}: ${what(r)}`}
                    detail={
                      r.missing_fields.length
                        ? `${r.missing_fields.length} question${r.missing_fields.length === 1 ? "" : "s"} left`
                        : "Ready to send"
                    }
                    meta={formatWhen(r.updated_at)}
                    onPress={() => navigation.navigate("Report", { id: r.id })}
                  />
                ))
              )}
            </Section>
          ) : null}

          <Button kind="quiet" label="Change password" onPress={() => navigation.navigate("Password")} />
          <Button kind="quiet" label="Sign out" onPress={() => void signOut()} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
