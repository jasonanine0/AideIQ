import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { ApiError } from "../api/client";
import type { PilotNumbers } from "../api/types";
import { useSignedIn } from "../auth/session";
import { PILOT_PERIODS, minutesLabel, pilotBasis, sentBackCount, shareLabel } from "../review/pilot";
import { color, space, type } from "../theme";
import { Choice, Notice, Screen, Section, Stat, Title } from "../ui";

type Period = (typeof PILOT_PERIODS)[number];

// The numbers the pilot is judged on, for the supervisor's house: how long reports take from
// start to send, and how often they are sent back. Counts and times only, no reports named.
export function PilotNumbersScreen() {
  const { api, me, handleAuthError } = useSignedIn();
  const [days, setDays] = useState<Period>(30);
  const [numbers, setNumbers] = useState<PilotNumbers>();
  const [error, setError] = useState<string>();

  useFocusEffect(
    useCallback(() => {
      let current = true;
      api.pilotNumbers(days).then((n) => {
        // A slow answer for the period just left must not replace the one picked since.
        if (!current) return;
        setNumbers(n);
        setError(undefined);
      }).catch((e) => {
        if (current && !handleAuthError(e)) setError(e instanceof ApiError ? e.message : "Couldn't load the pilot numbers.");
      });
      return () => {
        current = false;
      };
    }, [api, days, handleAuthError]),
  );

  const shown = numbers?.days === days ? numbers : undefined;

  return (
    <Screen>
      <Title sub={`Reports sent from ${me.house_name}.`}>Pilot numbers</Title>
      <View style={{ marginBottom: space.xl }}>
        <Choice options={PILOT_PERIODS.map((d) => ({ label: `Last ${d} days`, value: String(d) }))} value={String(days)} onChange={(v) => setDays(Number(v) as Period)} />
      </View>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {!shown && !error ? <ActivityIndicator color={color.brand} style={{ marginVertical: space.xl }} /> : null}

      {shown ? (
        <>
          <Section title="Start to send" description="From opening a new report to sending it to you the first time.">
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <Stat label="On average" value={minutesLabel(shown.average_minutes_to_send)} tone={shown.sent ? "brand" : "neutral"} />
              <Stat label="Middle report" value={minutesLabel(shown.median_minutes_to_send)} />
            </View>
          </Section>

          <Section title="Sent back" description="Reports you sent back to staff at least once, however many times.">
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <Stat label="Sent back" value={shareLabel(shown.sent_back_share)} tone={shown.sent_back ? "warning" : "neutral"} />
              <Stat label="Reports" value={sentBackCount(shown)} />
            </View>
          </Section>

          <Text style={[type.hint, { marginBottom: space.sm }]}>{pilotBasis(shown)}</Text>
          <Text style={type.hint}>
            Each report counts once, on the day staff first sent it. The middle report is the one half the others beat, so a draft left open overnight doesn't hide how quick most are.
          </Text>
        </>
      ) : null}
    </Screen>
  );
}
