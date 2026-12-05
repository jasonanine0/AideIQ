import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "../api/client";
import type { Client, Report } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { SupervisorRoutes } from "../navigation";
import { formatWhen } from "../report/questions";
import { color, space, type } from "../theme";
import { Button, Notice, Row, Section, Title } from "../ui";

const RECENT_APPROVED = 10;

export function ReviewQueueScreen({ navigation }: NativeStackScreenProps<SupervisorRoutes, "Queue">) {
  const { api, me, handleAuthError, signOut } = useSignedIn();
  const [reports, setReports] = useState<Report[]>();
  const [clients, setClients] = useState<Map<string, Client>>(new Map());
  const [staff, setStaff] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [r, c, s] = await Promise.all([api.myReports(), api.clients(), api.staff()]);
      setReports(r);
      setClients(new Map(c.map((x) => [x.id, x])));
      setStaff(new Map(s.map((x) => [x.id, x.display_name])));
      setError(undefined);
    } catch (e) {
      if (!handleAuthError(e)) setError(e instanceof ApiError ? e.message : "Couldn't load reports.");
    }
  }, [api, handleAuthError]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Oldest first: the report that has waited longest is the one most likely to be late.
  const waiting = (reports ?? [])
    .filter((r) => r.status === "submitted")
    .sort((a, b) => (a.submitted_at ?? "").localeCompare(b.submitted_at ?? ""));
  const sentBack = (reports ?? []).filter((r) => r.status === "returned");
  const approved = (reports ?? []).filter((r) => r.status === "approved").slice(0, RECENT_APPROVED);

  const title = (r: Report) => `${clients.get(r.client_id)?.initials ?? "Client"}: ${r.fields.incident_type ?? "Type not set"}`;
  const from = (r: Report) => staff.get(r.created_by) ?? "Staff";
  const flags = (r: Report) => {
    const out: string[] = [];
    if (r.warnings.includes("guardian_not_yet_notified")) out.push("Guardian not told");
    else if (r.warnings.includes("guardian_notice_over_2_hours")) out.push("Guardian told late");
    if (r.fields.injury_occurred) out.push(`Injury${r.fields.injury_level ? `, ${r.fields.injury_level}` : ""}`);
    if (r.fields.called_911) out.push("911 called");
    return out;
  };
  const open = (r: Report) => navigation.navigate("Review", { id: r.id });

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
          <Title sub={`Signed in as ${me.display_name}`}>Reports to review</Title>

          {error ? <Notice tone="danger">{error}</Notice> : null}

          {reports ? (
            <Section title={`Waiting for you (${waiting.length})`}>
              {waiting.length === 0 ? (
                <Text style={type.hint}>Nothing to review. New reports show here as soon as staff send them.</Text>
              ) : (
                waiting.map((r, i) => (
                  <Row
                    key={r.id}
                    last={i === waiting.length - 1}
                    title={title(r)}
                    detail={[`From ${from(r)}`, ...flags(r)].join("  ·  ")}
                    meta={r.submitted_at ? formatWhen(r.submitted_at) : undefined}
                    onPress={() => open(r)}
                  />
                ))
              )}
            </Section>
          ) : null}

          {sentBack.length > 0 ? (
            <Section title={`Sent back, waiting on staff (${sentBack.length})`}>
              {sentBack.map((r, i) => (
                <Row
                  key={r.id}
                  last={i === sentBack.length - 1}
                  title={title(r)}
                  detail={`${from(r)}  ·  ${r.return_reason ?? ""}`}
                  meta={formatWhen(r.updated_at)}
                  onPress={() => open(r)}
                />
              ))}
            </Section>
          ) : null}

          {approved.length > 0 ? (
            <Section title="Recently approved">
              {approved.map((r, i) => (
                <Row
                  key={r.id}
                  last={i === approved.length - 1}
                  title={title(r)}
                  detail={`Level ${r.confirmed_level}  ·  ${from(r)}`}
                  meta={r.approved_at ? formatWhen(r.approved_at) : undefined}
                  onPress={() => open(r)}
                />
              ))}
            </Section>
          ) : null}

          <Button kind="quiet" label="Change password" onPress={() => navigation.navigate("Password")} />
          <Button kind="quiet" label="Sign out" onPress={() => void signOut()} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
