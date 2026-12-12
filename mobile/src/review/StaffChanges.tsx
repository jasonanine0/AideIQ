import { History } from "lucide-react-native";
import { Text, View } from "react-native";
import type { ReportSend } from "../api/types";
import { QUESTIONS, formatWhen } from "../report/questions";
import { color, font, space, type } from "../theme";
import { Section } from "../ui";
import { answerText, resends } from "./history";

// Ends a value with a full stop for the screen reader, without doubling one staff typed.
const stop = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);

// What staff changed each time they sent the report again after a send back, newest first,
// with the note they were answering. Shows nothing for a report that was never sent back.
export function StaffChanges({ sends, staff, error }: { sends?: ReportSend[]; staff: string; error?: string }) {
  if (error) {
    return (
      <Section title="What staff changed" icon={History}>
        <Text style={[type.hint, { color: color.danger }]}>{error}</Text>
      </Section>
    );
  }
  const rounds = resends(sends ?? []);
  if (rounds.length === 0) return null;

  return (
    <Section
      title="What staff changed"
      icon={History}
      description={
        rounds.length === 1
          ? `${staff} sent this again after it was sent back.`
          : `${staff} has sent this again ${rounds.length} times after it was sent back. Newest first.`
      }
    >
      {rounds.map((send, i) => (
        <View
          key={send.number}
          style={i < rounds.length - 1 ? { paddingBottom: space.lg, marginBottom: space.lg, borderBottomWidth: 1, borderBottomColor: color.line } : undefined}
        >
          <Text style={type.small}>Sent again {formatWhen(send.sent_at)}</Text>
          <View style={{ marginTop: space.sm, marginBottom: space.md, paddingLeft: space.md, borderLeftWidth: 3, borderLeftColor: color.brandEdge }}>
            <Text style={type.small}>Note sent back {formatWhen(send.sent_back!.at)}</Text>
            <Text style={[type.body, { color: color.inkMuted }]}>{send.sent_back!.reason}</Text>
          </View>

          {send.changed.map((c) => {
            const before = answerText(c.field, c.before);
            const after = answerText(c.field, c.after);
            return (
              <View
                key={c.field}
                accessible
                accessibilityLabel={`${QUESTIONS[c.field]} Before: ${stop(before)} After: ${stop(after)}`}
                style={{ marginBottom: space.md }}
              >
                <Text style={[type.label, { fontFamily: font.semibold }]}>{QUESTIONS[c.field]}</Text>
                <Text style={[type.hint, { marginTop: 2 }]}>
                  Before: <Text style={{ color: before === "Blank" ? color.inkFaint : color.inkMuted, textDecorationLine: before === "Blank" ? "none" : "line-through" }}>{before}</Text>
                </Text>
                <Text style={[type.body, { marginTop: 2 }]}>
                  After: <Text style={after === "Blank" ? { color: color.inkFaint } : undefined}>{after}</Text>
                </Text>
              </View>
            );
          })}

          {send.transcript_changed ? (
            <Text style={type.hint}>They also recorded more. It's in what staff said in their recording, below.</Text>
          ) : null}
          {send.changed.length === 0 && !send.transcript_changed ? (
            <Text style={type.hint}>Sent again without changing any answers.</Text>
          ) : null}
        </View>
      ))}
    </Section>
  );
}
