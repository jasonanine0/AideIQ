import { useState, type ReactNode, type Ref } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { color, radius, space, touch, type } from "../theme";

export function Screen({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <SafeAreaView style={s.screen} edges={["bottom", "left", "right"]}>
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <View style={s.column}>{children}</View>
      </ScrollView>
      {footer ? (
        <View style={s.footer}>
          <View style={s.column}>{footer}</View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

export function Title({ children, sub }: { children: string; sub?: string }) {
  return (
    <View style={{ marginBottom: space.xl }}>
      <Text style={type.title} accessibilityRole="header">
        {children}
      </Text>
      {sub ? <Text style={[type.hint, { marginTop: space.xs }]}>{sub}</Text> : null}
    </View>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={[type.heading, { marginBottom: space.md }]} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  kind?: "primary" | "secondary" | "quiet";
  busy?: boolean;
  disabled?: boolean;
};

export function Button({ label, onPress, kind = "primary", busy, disabled }: ButtonProps) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      onPress={off ? undefined : onPress}
      style={({ pressed }) => [
        s.button,
        kind === "primary" && { backgroundColor: pressed ? color.brandPressed : color.brand },
        kind === "secondary" && [s.buttonSecondary, pressed && { backgroundColor: color.brandTint }],
        kind === "quiet" && [s.buttonQuiet, pressed && { backgroundColor: color.canvas }],
        off && { opacity: 0.5 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={kind === "primary" ? "#fff" : color.brand} />
      ) : (
        <Text style={[s.buttonText, kind !== "primary" && { color: color.brand }]}>{label}</Text>
      )}
    </Pressable>
  );
}

type FieldProps = {
  label: string;
  hint?: string;
  error?: string;
  needed?: boolean;
  // Marks an answer the recording filled in, so staff know to check it.
  recorded?: boolean;
  // The words from the recording that support the answer.
  quote?: string;
  children: ReactNode;
};

export function Field({ label, hint, error, needed, recorded, quote, children }: FieldProps) {
  return (
    <View style={s.field}>
      <View style={s.labelRow}>
        <Text style={type.label}>{label}</Text>
        {needed ? <Text style={s.needed}>Needed</Text> : recorded ? <Text style={s.recorded}>From recording</Text> : null}
      </View>
      {hint ? <Text style={[type.hint, { marginBottom: space.sm }]}>{hint}</Text> : null}
      {children}
      {recorded && quote ? <Text style={s.quote}>You said: &ldquo;{quote}&rdquo;</Text> : null}
      {error ? (
        <Text style={s.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function Input(props: TextInputProps & { invalid?: boolean; ref?: Ref<TextInputInstance> }) {
  const [focused, setFocused] = useState(false);
  const { invalid, style, multiline, ...rest } = props;
  return (
    <TextInput
      placeholderTextColor={color.inkFaint}
      {...rest}
      multiline={multiline}
      onFocus={(e) => {
        setFocused(true);
        rest.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        rest.onBlur?.(e);
      }}
      style={[
        s.input,
        multiline && s.inputMultiline,
        focused && { borderColor: color.focus, borderWidth: 2, paddingHorizontal: space.md - 1 },
        invalid && { borderColor: color.danger },
        style,
      ]}
    />
  );
}

export function Choice<T extends string | boolean>({
  options,
  value,
  onChange,
  wrap,
}: {
  options: { label: string; value: T }[];
  value: T | undefined;
  onChange: (v: T) => void;
  wrap?: boolean;
}) {
  return (
    <View style={[s.choiceRow, wrap && { flexWrap: "wrap" }]} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(o.value)}
            style={[s.choice, !wrap && { flex: 1 }, on && s.choiceOn]}
          >
            <Text style={[type.body, on && { color: color.brand, fontWeight: "600" }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Notice({ tone, title, children }: { tone: "warning" | "danger" | "info"; title?: string; children: ReactNode }) {
  const palette = {
    warning: { bg: color.warningTint, fg: color.warning, edge: "#E9C77F" },
    danger: { bg: color.dangerTint, fg: color.danger, edge: "#F1B4AE" },
    info: { bg: color.brandTint, fg: color.brand, edge: "#B9D9D6" },
  }[tone];
  return (
    <View
      style={[s.notice, { backgroundColor: palette.bg, borderColor: palette.edge }]}
      accessibilityRole={tone === "info" ? "text" : "alert"}
    >
      {title ? <Text style={[type.label, { color: palette.fg, marginBottom: space.xs }]}>{title}</Text> : null}
      {typeof children === "string" ? <Text style={[type.body, { color: color.ink }]}>{children}</Text> : children}
    </View>
  );
}

export function Row({ title, detail, meta, onPress, last }: { title: string; detail?: string; meta?: string; onPress: () => void; last?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [s.row, last && { borderBottomWidth: 0 }, pressed && { backgroundColor: color.canvas }]}
    >
      <View style={{ flex: 1 }}>
        <Text style={type.label}>{title}</Text>
        {detail ? (
          <Text style={[type.hint, { marginTop: 2 }]} numberOfLines={2}>
            {detail}
          </Text>
        ) : null}
      </View>
      {meta ? <Text style={type.small}>{meta}</Text> : null}
      <Text style={s.chevron}>›</Text>
    </Pressable>
  );
}

// A read only answer: the question, then what was said. Empty answers say so plainly.
export function Detail({ label, value, quote, last }: { label: string; value?: string; quote?: string; last?: boolean }) {
  return (
    <View style={[s.detail, last && { borderBottomWidth: 0, paddingBottom: 0 }]}>
      <Text style={type.small}>{label}</Text>
      <Text style={[type.body, { marginTop: 2 }, !value && { color: color.inkFaint }]}>{value || "Not answered"}</Text>
      {value && quote ? <Text style={s.quote}>From the recording: &ldquo;{quote}&rdquo;</Text> : null}
    </View>
  );
}

// A bordered white card holding tappable rows.
export function List({ children }: { children: ReactNode }) {
  return <View style={s.list}>{children}</View>;
}

export function Loading() {
  return (
    <View style={[s.screen, { justifyContent: "center", alignItems: "center" }]}>
      <ActivityIndicator color={color.brand} size="large" />
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  scroll: { paddingVertical: space.xl, paddingHorizontal: space.lg },
  column: { width: "100%", maxWidth: 560, alignSelf: "center" },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
    backgroundColor: color.surface,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    gap: space.sm,
  },
  section: {
    backgroundColor: color.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    padding: space.lg,
    marginBottom: space.lg,
  },
  button: {
    minHeight: touch,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.lg,
  },
  buttonSecondary: { borderWidth: 1.5, borderColor: color.brand, backgroundColor: color.surface },
  buttonQuiet: { backgroundColor: "transparent" },
  buttonText: { fontSize: 17, fontWeight: "600", color: "#fff" },
  field: { marginBottom: space.lg },
  labelRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm, marginBottom: space.xs },
  recorded: {
    fontSize: 12,
    fontWeight: "700",
    color: color.brand,
    backgroundColor: color.brandTint,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  needed: {
    fontSize: 12,
    fontWeight: "700",
    color: color.warning,
    backgroundColor: color.warningTint,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  error: { ...type.hint, color: color.danger, marginTop: space.xs },
  input: {
    minHeight: touch,
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    fontSize: 17,
    color: color.ink,
    backgroundColor: color.surface,
  },
  inputMultiline: { minHeight: 120, paddingTop: space.md, paddingBottom: space.md, textAlignVertical: "top" },
  choiceRow: { flexDirection: "row", gap: space.sm },
  choice: {
    minHeight: 48,
    paddingHorizontal: space.lg,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  choiceOn: { borderColor: color.brand, borderWidth: 2, backgroundColor: color.brandTint },
  notice: { borderWidth: 1, borderRadius: radius.md, padding: space.md, marginBottom: space.lg },
  quote: { ...type.small, color: color.brand, marginTop: space.xs, fontStyle: "italic" },
  detail: {
    paddingBottom: space.md,
    marginBottom: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.md,
    minHeight: touch + 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  list: {
    backgroundColor: color.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    paddingHorizontal: space.lg,
  },
  chevron: { fontSize: 24, color: color.inkFaint, marginLeft: space.xs },
});
