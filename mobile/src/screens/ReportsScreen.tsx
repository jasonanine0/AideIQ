import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "../api/client";
import type { Client, Report } from "../api/types";
import { useSignedIn } from "../auth/session";
import { deviceStoreLasts } from "../auth/storage";
import type { Routes } from "../navigation";
import { formatWhen } from "../report/questions";
import { sendUnsent, unsentStore } from "../report/unsent";
import { useEvery } from "../review/useEvery";
import { color, radius, space, type } from "../theme";
import { FilePen, FilePlus2, KeyRound, LogOut, Mic, Undo2 } from "lucide-react-native";
import { AppHeader, Badge, Button, List, Notice, Row } from "../ui";
import { VoiceToText } from "../ui/voice";

export function ReportsScreen({ navigation }: NativeStackScreenProps<Routes, "Reports">) {
  const { api, me, handleAuthError, signOut } = useSignedIn();
  const [reports, setReports] = useState<Report[]>();
  const [clients, setClients] = useState<Map<string, Client>>(new Map());
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  // Reports with answers still waiting on the device for a connection.
  const [waiting, setWaiting] = useState(0);
  const unsent = useMemo(() => unsentStore(me.id), [me.id]);

  const load = useCallback(async () => {
    try {
      // Send answers left on the device first, so the list shows what the server now has.
      const { left } = await sendUnsent(api.save, unsent).catch(() => ({ left: 0 }));
      setWaiting(left);
      const [r, c] = await Promise.all([api.myReports(), api.clients()]);
      setReports(r);
      setClients(new Map(c.map((x) => [x.id, x])));
      setError(undefined);
    } catch (e) {
      if (!handleAuthError(e)) setError(e instanceof ApiError ? e.message : "Couldn't load your reports.");
    }
  }, [api, handleAuthError, unsent]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useEvery(() => void load(), 30_000, waiting > 0);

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
          <AppHeader title="Incident reports" name={me.display_name} role="Direct support professional" house={me.house_name} />

          <View style={{ backgroundColor: color.night, borderRadius: radius.xl, padding: space.xl, gap: space.lg, marginBottom: space.xl }}>
            {me.voice_enabled ? <VoiceToText height={44} /> : null}
            <View style={{ gap: space.xs }}>
              <Text style={[type.title, { fontSize: 24, lineHeight: 29, color: color.onNight }]}>
                {me.voice_enabled ? "Say what happened" : "Did something happen?"}
              </Text>
              <Text style={[type.hint, { fontSize: 15, lineHeight: 22, color: color.onNightMuted }]}>
                {me.voice_enabled
                  ? "Talk it through once. Your answers fill in, with your own words beside them to check."
                  : "Answer in plain words. It saves as you go, and you check it before it's sent."}
              </Text>
            </View>
            <Button kind="voice" label="New incident report" icon={me.voice_enabled ? Mic : FilePlus2} onPress={() => navigation.navigate("NewReport")} />
          </View>

          {error ? <Notice tone="danger">{error}</Notice> : null}
          {waiting > 0 ? (
            <Notice tone="warning" title="Not sent yet">
              {`Your latest answers on ${waiting === 1 ? "1 report are" : `${waiting} reports are`} kept ${deviceStoreLasts ? "on this phone" : "in this tab"}. They will send when you're back online.`}
            </Notice>
          ) : null}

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
