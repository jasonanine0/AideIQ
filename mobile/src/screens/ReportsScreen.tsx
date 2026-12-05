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
import { FilePen, FilePlus2, KeyRound, LogOut, Undo2 } from "lucide-react-native";
import { AppHeader, Badge, Button, List, Notice, Row } from "../ui";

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
          <AppHeader title="Incident reports" name={me.display_name} role="Direct support professional" />

          <View style={{ marginBottom: space.xl }}>
            <Button label="New incident report" icon={FilePlus2} onPress={() => navigation.navigate("NewReport")} />
          </View>

          {error ? <Notice tone="danger">{error}</Notice> : null}

          {returned.length > 0 ? (
            <>
              <Text style={[type.heading, { marginBottom: space.md }]}>Sent back to you ({returned.length})</Text>
              <List>
                {returned.map((r, i) => (
                  <Row
                    key={r.id}
                    icon={Undo2}
                    last={i === returned.length - 1}
                    title={`${who(r)}: ${what(r)}`}
                    detail={r.return_reason ?? undefined}
                    meta={formatWhen(r.updated_at)}
                    badges={<Badge label="Needs changes" tone="warning" />}
                    onPress={() => navigation.navigate("Report", { id: r.id })}
                  />
                ))}
              </List>
            </>
          ) : null}

          {reports ? (
            <>
              <Text style={[type.heading, { marginBottom: space.md }]}>Drafts</Text>
              {drafts.length === 0 ? (
                <View style={{ alignItems: "center", paddingVertical: space.xl, marginBottom: space.lg }}>
                  <FilePen size={28} color={color.inkFaint} />
                  <Text style={[type.label, { marginTop: space.sm }]}>No drafts</Text>
                  <Text style={[type.hint, { textAlign: "center", marginTop: 2 }]}>Reports you've sent to your supervisor don't show here.</Text>
                </View>
              ) : (
                <List>
                  {drafts.map((r, i) => (
                    <Row
                      key={r.id}
                      icon={FilePen}
                      last={i === drafts.length - 1}
                      title={`${who(r)}: ${what(r)}`}
                      meta={formatWhen(r.updated_at)}
                      badges={
                        r.missing_fields.length ? (
                          <Badge label={`${r.missing_fields.length} question${r.missing_fields.length === 1 ? "" : "s"} left`} tone="neutral" />
                        ) : (
                          <Badge label="Ready to send" tone="success" />
                        )
                      }
                      onPress={() => navigation.navigate("Report", { id: r.id })}
                    />
                  ))}
                </List>
              )}
            </>
          ) : null}

          <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.sm }}>
            <View style={{ flex: 1 }}>
              <Button kind="quiet" icon={KeyRound} label="Password" onPress={() => navigation.navigate("Password")} />
            </View>
            <View style={{ flex: 1 }}>
              <Button kind="quiet" icon={LogOut} label="Sign out" onPress={() => void signOut()} />
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
