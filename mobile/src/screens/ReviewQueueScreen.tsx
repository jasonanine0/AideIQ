import { useFocusEffect, useIsFocused } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "../api/client";
import type { Client, Report } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { SupervisorRoutes } from "../navigation";
import { formatWhen } from "../report/questions";
import { CHECK_EVERY_MS, isStale, newReports, suggestionStyle, tabTitle } from "../review/alerts";
import { useEvery } from "../review/useEvery";
import { color, space, type } from "../theme";
import { BellRing, ClipboardCheck, ClipboardList, KeyRound, LogOut, Undo2 } from "lucide-react-native";
import { HouseLocationCard } from "./HouseLocationCard";
import { PilotNumbersCard } from "./PilotNumbersCard";
import { ShiftsCard } from "./ShiftsCard";
import { StaffCard } from "./StaffCard";
import { AppHeader, Badge, Button, List, Notice, Row, Stat } from "../ui";

const RECENT_APPROVED = 10;

export function ReviewQueueScreen({ navigation }: NativeStackScreenProps<SupervisorRoutes, "Queue">) {
  const { api, me, handleAuthError, signOut } = useSignedIn();
  const [reports, setReports] = useState<Report[]>();
  const [clients, setClients] = useState<Map<string, Client>>(new Map());
  const [staff, setStaff] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  // Waiting reports already on screen when the list first loaded, or opened since. Anything
  // else that turns up is marked New until the supervisor opens it.
  const seen = useRef<Set<string>>(undefined);
  const focused = useIsFocused();

  const load = useCallback(async () => {
    try {
      const [r, c, s] = await Promise.all([api.myReports(), api.clients(), api.staff()]);
      seen.current ??= new Set(r.filter((x) => x.status === "submitted").map((x) => x.id));
      setReports(r);
      setClients(new Map(c.map((x) => [x.id, x])));
      setStaff(new Map(s.map((x) => [x.id, x.display_name])));
      setError(undefined);
      setCheckFailed(false);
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
  const fresh = newReports(seen.current ?? new Set(), waiting);
  const sentBack = (reports ?? []).filter((r) => r.status === "returned");
  const approved = (reports ?? []).filter((r) => r.status === "approved").slice(0, RECENT_APPROVED);

  // Every minute, a cheap count from the server. The full list, which means decrypting every
  // report, is only fetched again when that count says something changed.
  const onScreen = useRef<Report[]>([]);
  useEffect(() => {
    onScreen.current = waiting;
  });
  const check = useCallback(async () => {
    try {
      const summary = await api.waiting();
      setCheckFailed(false);
      if (isStale(summary, onScreen.current)) await load();
    } catch (e) {
      if (!handleAuthError(e)) setCheckFailed(true);
    }
  }, [api, load, handleAuthError]);
  useEvery(() => void check(), CHECK_EVERY_MS, focused && reports !== undefined);

  useEffect(() => {
    if (Platform.OS !== "web" || !reports) return;
    const before = document.title;
    document.title = tabTitle(waiting.length);
    return () => {
      document.title = before;
    };
  }, [reports, waiting.length]);

  const title = (r: Report) => `${clients.get(r.client_id)?.initials ?? "Client"}: ${r.fields.incident_type ?? "Type not set"}`;
  const from = (r: Report) => staff.get(r.created_by) ?? "Staff";
  const suggestion = (r: Report) => suggestionStyle(r.suggested_level);
  const urgent = (r: Report) => {
    const tone = suggestion(r)?.tone;
    return tone === "danger" || tone === "warning" ? tone : undefined;
  };
  const flags = (r: Report) => (
    <>
      {r.warnings.includes("guardian_not_yet_notified") ? (
        <Badge label="Guardian not told" tone="danger" />
      ) : r.warnings.includes("guardian_notice_over_2_hours") ? (
        <Badge label="Guardian told late" tone="warning" />
      ) : null}
      {r.fields.injury_occurred ? <Badge label={`Injury${r.fields.injury_level ? `, ${r.fields.injury_level}` : ""}`} tone="warning" /> : null}
      {r.fields.called_911 ? <Badge label="911 called" tone="danger" /> : null}
      {suggestion(r) ? <Badge label={suggestion(r)!.label} tone={suggestion(r)!.tone} /> : null}
    </>
  );
  const open = (r: Report) => {
    seen.current?.add(r.id);
    navigation.navigate("Review", { id: r.id });
  };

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
          <AppHeader title="Reports to review" name={me.display_name} role="Supervisor" house={me.house_name} />

          {error ? <Notice tone="danger">{error}</Notice> : null}
          {checkFailed && !error ? (
            <Notice tone="warning">Couldn't check for new reports. Trying again in a minute, or pull down to refresh.</Notice>
          ) : null}

          {reports ? (
            <View style={{ flexDirection: "row", gap: space.sm, marginBottom: space.xl }}>
              <Stat label="Waiting" value={waiting.length} tone={waiting.length ? "brand" : "neutral"} />
              <Stat label="Sent back" value={sentBack.length} />
              <Stat label="Approved" value={(reports ?? []).filter((r) => r.status === "approved").length} />
            </View>
          ) : null}

          {reports ? (
            <>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, marginBottom: space.md }}>
                <Text style={type.heading}>Waiting for you ({waiting.length})</Text>
                {fresh.size > 0 ? <Badge label={`${fresh.size} new`} tone="brand" icon={BellRing} /> : null}
              </View>
              {waiting.length === 0 ? (
                <View style={{ alignItems: "center", paddingVertical: space.xl, marginBottom: space.lg }}>
                  <ClipboardCheck size={28} color={color.inkFaint} />
                  <Text style={[type.label, { marginTop: space.sm }]}>Nothing to review</Text>
                  <Text style={[type.hint, { textAlign: "center", marginTop: 2 }]}>New reports show here within a minute of staff sending them.</Text>
                </View>
              ) : (
                <List>
                  {waiting.map((r, i) => (
                    <Row
                      key={r.id}
                      icon={ClipboardList}
                      last={i === waiting.length - 1}
                      tone={urgent(r)}
                      spokenNote={[fresh.has(r.id) ? "New" : "", suggestion(r)?.label ?? ""].filter(Boolean).join(", ")}
                      title={title(r)}
                      detail={`From ${from(r)}`}
                      meta={r.submitted_at ? formatWhen(r.submitted_at) : undefined}
                      badges={
                        <>
                          {fresh.has(r.id) ? <Badge label="New" tone="brand" /> : null}
                          {flags(r)}
                        </>
                      }
                      onPress={() => open(r)}
                    />
                  ))}
                </List>
              )}
            </>
          ) : null}

          {sentBack.length > 0 ? (
            <>
              <Text style={[type.heading, { marginBottom: space.md }]}>Sent back, waiting on staff ({sentBack.length})</Text>
              <List>
                {sentBack.map((r, i) => (
                  <Row
                    key={r.id}
                    icon={Undo2}
                    last={i === sentBack.length - 1}
                    title={title(r)}
                    detail={`${from(r)}  ·  ${r.return_reason ?? ""}`}
                    meta={formatWhen(r.updated_at)}
                    onPress={() => open(r)}
                  />
                ))}
              </List>
            </>
          ) : null}

          {approved.length > 0 ? (
            <>
              <Text style={[type.heading, { marginBottom: space.md }]}>Recently approved</Text>
              <List>
                {approved.map((r, i) => (
                  <Row
                    key={r.id}
                    icon={ClipboardCheck}
                    last={i === approved.length - 1}
                    title={title(r)}
                    detail={from(r)}
                    meta={r.approved_at ? formatWhen(r.approved_at) : undefined}
                    badges={<Badge label={`Level ${r.confirmed_level}`} tone="success" />}
                    onPress={() => open(r)}
                  />
                ))}
              </List>
            </>
          ) : null}

          {reports ? <ShiftsCard /> : null}
          {reports ? <StaffCard /> : null}
          {reports ? <PilotNumbersCard /> : null}
          {reports ? <HouseLocationCard /> : null}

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
