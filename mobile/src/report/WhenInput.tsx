import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Choice, Field, Input } from "../ui";
import { color, radius, space, type } from "../theme";
import { isDate, localDate, localTime, normalizeTime, yesterday } from "./questions";

type Props = {
  dateLabel: string;
  timeLabel: string;
  date?: string;
  time?: string;
  onChange: (v: { date?: string; time?: string }) => void;
  neededDate?: boolean;
  neededTime?: boolean;
  recordedDate?: boolean;
  recordedTime?: boolean;
};

// Date as Today / Yesterday / typed, and a time that accepts "230", "2:30" or "14:30".
export function WhenInput({ dateLabel, timeLabel, date, time, onChange, neededDate, neededTime, recordedDate, recordedTime }: Props) {
  const today = localDate();
  const yday = yesterday();
  const preset = date === today ? "today" : date === yday ? "yesterday" : date ? "other" : undefined;
  const [mode, setMode] = useState<"today" | "yesterday" | "other" | undefined>(preset);
  const [otherDate, setOtherDate] = useState(preset === "other" ? date! : "");
  const [dateError, setDateError] = useState<string>();
  const [timeText, setTimeText] = useState(time ?? "");
  const [timeError, setTimeError] = useState<string>();

  useEffect(() => setTimeText(time ?? ""), [time]);
  useEffect(() => {
    if (date === today) setMode("today");
    else if (date === yday) setMode("yesterday");
    else if (date) setMode("other");
  }, [date, today, yday]);

  const commitTime = (raw: string) => {
    if (!raw.trim()) return setTimeError(undefined);
    const t = normalizeTime(raw);
    if (!t) return setTimeError("Use a time like 14:30 or 2:30");
    setTimeError(undefined);
    setTimeText(t);
    onChange({ time: t });
  };

  return (
    <View>
      <Field label={dateLabel} needed={neededDate} recorded={recordedDate} error={dateError}>
        <Choice
          options={[
            { label: "Today", value: "today" },
            { label: "Yesterday", value: "yesterday" },
            { label: "Earlier", value: "other" },
          ]}
          value={mode}
          onChange={(m) => {
            setMode(m);
            setDateError(undefined);
            if (m === "today") onChange({ date: today });
            if (m === "yesterday") onChange({ date: yday });
          }}
        />
        {mode === "other" ? (
          <Input
            style={{ marginTop: space.sm }}
            value={otherDate}
            onChangeText={setOtherDate}
            onBlur={() => {
              if (!otherDate) return;
              if (!isDate(otherDate)) return setDateError("Use the format 2026-11-04");
              if (otherDate > today) return setDateError("That date is in the future");
              setDateError(undefined);
              onChange({ date: otherDate });
            }}
            placeholder="YYYY-MM-DD"
            inputMode="numeric"
            accessibilityLabel={`${dateLabel}, other day`}
            invalid={!!dateError}
          />
        ) : null}
      </Field>

      <Field label={timeLabel} hint="24 hour clock, or tap Now" needed={neededTime} recorded={recordedTime} error={timeError}>
        <View style={st.timeRow}>
          <Input
            style={{ flex: 1, minWidth: 0 }}
            value={timeText}
            onChangeText={setTimeText}
            onBlur={() => commitTime(timeText)}
            onSubmitEditing={() => commitTime(timeText)}
            placeholder="14:30"
            inputMode="numeric"
            accessibilityLabel={timeLabel}
            invalid={!!timeError}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Use the time right now"
            onPress={() => {
              const t = localTime();
              setTimeText(t);
              setTimeError(undefined);
              setMode("today");
              onChange({ date: today, time: t });
            }}
            style={({ pressed }) => [st.now, pressed && { backgroundColor: color.brandTint }]}
          >
            <Text style={[type.label, { color: color.brand }]}>Now</Text>
          </Pressable>
        </View>
      </Field>
    </View>
  );
}

const st = StyleSheet.create({
  timeRow: { flexDirection: "row", gap: space.sm },
  now: {
    width: 80,
    flexShrink: 0,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: color.brand,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.surface,
  },
});
