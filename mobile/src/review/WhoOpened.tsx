import { Eye } from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { AuditEvent } from "../api/types";
import { color, font, space, type } from "../theme";
import { Section } from "../ui";
import { people, trailRows, whenText } from "./audit";

// Enough to answer "who was in here lately" without a long scroll; the rest is one tap away.
const SHOWN = 8;

// Who opened, changed, sent, approved or downloaded the report, and when, newest first, from
// the audit log. Shows nothing while loading, and says so if it couldn't be loaded rather
// than looking like nobody opened it.
export function WhoOpened({ events, meId, error }: { events?: AuditEvent[]; meId?: string; error?: string }) {
  const [showAll, setShowAll] = useState(false);

  if (error) {
    return (
      <Section title="Who opened this" icon={Eye}>
        <Text style={[type.hint, { color: color.danger }]}>{error}</Text>
      </Section>
    );
  }
  if (!events) return null;

  const rows = trailRows(events, meId);
  const shown = showAll ? rows : rows.slice(0, SHOWN);
  const count = people(events);

  return (
    <Section
      title="Who opened this"
      icon={Eye}
      description={`${count === 1 ? "1 person has" : `${count} people have`} been in this report. Newest first. Every look is kept, yours included.`}
    >
      {shown.map((row, i) => (
        <View
          key={row.key}
          accessible
          accessibilityLabel={`${row.who}, ${row.role}, ${row.did}. ${whenText(row)}.`}
          style={{
            paddingVertical: space.sm,
            borderBottomWidth: i < shown.length - 1 ? 1 : 0,
            borderBottomColor: color.line,
          }}
        >
          <Text style={type.body}>
            <Text style={{ fontFamily: font.semibold }}>{row.who}</Text> {row.did}
          </Text>
          <Text style={[type.hint, { marginTop: 2 }]}>
            {row.role === "supervisor" ? "Supervisor" : "Staff"}  ·  {whenText(row)}
          </Text>
        </View>
      ))}

      {rows.length > SHOWN ? (
        <Pressable onPress={() => setShowAll((v) => !v)} accessibilityRole="button" style={{ paddingTop: space.md }}>
          <Text style={[type.label, { color: color.brand }]}>{showAll ? "Show fewer" : `Show all ${rows.length}`}</Text>
        </Pressable>
      ) : null}
    </Section>
  );
}
