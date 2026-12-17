import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CalendarCheck, CalendarX } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { ApiError } from "../api/client";
import type { Shift, ShiftStaff } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { SupervisorRoutes } from "../navigation";
import { isDate, localDate, normalizeTime } from "../report/questions";
import { COMMON_SHIFTS, dayLabel, onNow, shiftHours, shiftRange, splitShift } from "../shifts/times";
import { accessNote, whoLabel } from "../shifts/who";
import { color, space, type } from "../theme";
import { Button, Choice, Field, Input, Notice, Screen, Title } from "../ui";

const tomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return localDate(d);
};

// Add a shift, or change or remove one. A shift is what lets a staff member sign in, so
// the screen says plainly what each button does to their access.
export function ShiftScreen({ navigation, route }: NativeStackScreenProps<SupervisorRoutes, "Shift">) {
  const { api, me, handleAuthError } = useSignedIn();
  const grace = me.shift_grace_minutes;
  const editing = route.params?.shift;
  const underWay = editing ? onNow(editing) : false;
  const initial = editing ? splitShift(editing) : { date: localDate(), start: "", end: "" };

  const [staff, setStaff] = useState<ShiftStaff[]>();
  // Coming straight from adding someone, the new account is already picked.
  const [who, setWho] = useState(editing?.user_id ?? route.params?.userId);
  const [dayMode, setDayMode] = useState(initial.date === localDate() ? "today" : initial.date === tomorrow() ? "tomorrow" : "other");
  const [otherDate, setOtherDate] = useState(initial.date);
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    if (editing) return;
    // Active staff set up for this house, including those who cover it from another house.
    api.shiftStaff().then(setStaff).catch((e) => {
      if (!handleAuthError(e)) setError("Couldn't load your staff list.");
    });
  }, [api, editing, handleAuthError]);

  const date = dayMode === "today" ? localDate() : dayMode === "tomorrow" ? tomorrow() : otherDate;
  const preset = COMMON_SHIFTS.find((p) => p.start === start && p.end === end)?.label;

  const explain = (e: unknown, fallback: string) => {
    if (handleAuthError(e)) return;
    if (e instanceof ApiError && e.code === "overlap") {
      const other = (e.details as { shift?: Shift } | undefined)?.shift;
      return setError(other ? `${e.message} (${dayLabel(other.starts_at)}, ${shiftHours(other)})` : e.message);
    }
    setError(e instanceof ApiError ? e.message : fallback);
  };

  const save = async () => {
    setError(undefined);
    if (!editing && !who) return setError("Pick who the shift is for.");
    const s = normalizeTime(start);
    const e = normalizeTime(end);
    if (!s || !e) return setError("Enter a start and end time, like 07:00 and 15:00.");
    const range = shiftRange(date, s, e);
    if ("error" in range) return setError(range.error);
    setBusy(true);
    try {
      if (!editing) await api.addShift(who!, range.starts_at, range.ends_at);
      else if (underWay) await api.changeShift(editing.id, { ends_at: range.ends_at });
      else await api.changeShift(editing.id, range);
      navigation.goBack();
    } catch (err) {
      explain(err, "Couldn't save the shift. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!editing) return;
    if (!confirmRemove) return setConfirmRemove(true);
    setError(undefined);
    setBusy(true);
    try {
      await api.removeShift(editing.id);
      navigation.goBack();
    } catch (err) {
      explain(err, "Couldn't remove the shift. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const person = editing ? { id: editing.user_id, display_name: editing.display_name, home_house: null } : staff?.find((s) => s.id === who);
  const intro = editing
    ? `${dayLabel(editing.starts_at)}, ${shiftHours(editing)}`
    : grace ? `Staff can sign in from ${grace} minutes before a shift to ${grace} minutes after it.` : "Staff can sign in only during a shift.";
  const underWayNote = `This shift has started, so only its end time can change. Ending it now keeps it on record${
    grace && editing ? ` and gives ${editing.display_name} ${grace} minutes to finish any open report` : ""
  }.`;

  return (
    <Screen
      footer={
        <View style={{ gap: space.sm }}>
          <Button label={editing ? "Save changes" : "Add shift"} icon={CalendarCheck} onPress={() => void save()} busy={busy} />
          {editing ? (
            <Button
              kind={confirmRemove ? "danger" : "quiet"}
              icon={CalendarX}
              label={
                confirmRemove
                  ? underWay ? "Tap again to end it now" : "Tap again to remove it"
                  : underWay ? "End this shift now" : "Remove shift"
              }
              onPress={() => void remove()}
              disabled={busy}
            />
          ) : null}
        </View>
      }
    >
      <Title sub={intro}>
        {editing ? `${editing.display_name}'s shift` : "Add a shift"}
      </Title>

      {underWay ? (
        <Notice tone="info" title="On shift now">
          {underWayNote}
        </Notice>
      ) : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}

      {!editing ? (
        <Field label="Who">
          {staff === undefined ? (
            <Text style={type.hint}>Loading staff…</Text>
          ) : staff.length === 0 ? (
            <Text style={type.hint}>Nobody is set up to work in this house yet.</Text>
          ) : (
            <Choice wrap options={staff.map((s) => ({ label: whoLabel(s), value: s.id }))} value={who} onChange={setWho} />
          )}
        </Field>
      ) : null}

      {!underWay ? (
        <Field label="Day it starts">
          <Choice
            options={[
              { label: "Today", value: "today" },
              { label: "Tomorrow", value: "tomorrow" },
              { label: "Another day", value: "other" },
            ]}
            value={dayMode}
            onChange={setDayMode}
          />
          {dayMode === "other" ? (
            <Input
              style={{ marginTop: space.sm }}
              value={otherDate}
              onChangeText={setOtherDate}
              placeholder="YYYY-MM-DD"
              inputMode="numeric"
              accessibilityLabel="Shift date"
              invalid={!!otherDate && !isDate(otherDate)}
            />
          ) : null}
        </Field>
      ) : null}

      {!underWay ? (
        <Field label="Shift">
          <Choice
            options={COMMON_SHIFTS.map((p) => ({ label: p.label, value: p.label }))}
            value={preset}
            onChange={(label) => {
              const p = COMMON_SHIFTS.find((x) => x.label === label)!;
              setStart(p.start);
              setEnd(p.end);
            }}
          />
        </Field>
      ) : null}

      <View style={{ flexDirection: "row", gap: space.md }}>
        <View style={{ flex: 1 }}>
          <Field label="Starts">
            <Input
              value={start}
              onChangeText={setStart}
              onBlur={() => setStart((t) => normalizeTime(t) ?? t)}
              placeholder="07:00"
              inputMode="numeric"
              accessibilityLabel="Start time"
              editable={!underWay}
              style={underWay ? { color: color.inkMuted } : undefined}
            />
          </Field>
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Ends">
            <Input
              value={end}
              onChangeText={setEnd}
              onBlur={() => setEnd((t) => normalizeTime(t) ?? t)}
              placeholder="15:00"
              inputMode="numeric"
              accessibilityLabel="End time"
            />
          </Field>
        </View>
      </View>
      <Text style={[type.small, { color: color.inkMuted }]}>
        24 hour clock. An end time earlier than the start means the shift runs past midnight.
        {accessNote(person, me.house_name)}
      </Text>
    </Screen>
  );
}
