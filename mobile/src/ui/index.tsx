import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  House as HouseIcon,
  Info,
  Mic,
  type LucideIcon,
} from "lucide-react-native";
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
import { color, font, radius, shadow, space, touch, type } from "../theme";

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

// A card with a heading.
export function Section({ title, description, icon: Icon, children }: { title: string; description?: string; icon?: LucideIcon; children: ReactNode }) {
  return (
    <View style={s.card}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, marginBottom: description ? 2 : space.lg }}>
        {Icon ? <Icon size={18} color={color.inkMuted} strokeWidth={2} /> : null}
        <Text style={type.heading} accessibilityRole="header">
          {title}
        </Text>
      </View>
      {description ? <Text style={[type.hint, { marginBottom: space.lg }]}>{description}</Text> : null}
      {children}
    </View>
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  // "voice" is the main action on a dark panel.
  kind?: "primary" | "secondary" | "quiet" | "danger" | "voice";
  icon?: LucideIcon;
  busy?: boolean;
  disabled?: boolean;
  compact?: boolean;
};

export function Button({ label, onPress, kind = "primary", icon: Icon, busy, disabled, compact }: ButtonProps) {
  const off = disabled || busy;
  const ink = kind === "voice" ? color.night : kind === "primary" || kind === "danger" ? "#fff" : kind === "quiet" ? color.brand : color.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      onPress={off ? undefined : onPress}
      style={({ pressed }) => [
        s.button,
        compact && { paddingHorizontal: space.md },
        kind === "primary" && [s.shadowed, { backgroundColor: pressed ? color.brandPressed : color.brand }],
        kind === "voice" && { backgroundColor: color.highlight, minHeight: touch + 8, opacity: pressed ? 0.85 : 1 },
        kind === "danger" && [s.shadowed, { backgroundColor: pressed ? color.dangerInk : color.danger }],
        kind === "secondary" && [s.buttonSecondary, pressed && { backgroundColor: color.muted }],
        kind === "quiet" && pressed && { backgroundColor: color.muted },
        off && { opacity: 0.5 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <>
          {Icon ? <Icon size={18} color={ink} strokeWidth={2.2} /> : null}
          <Text style={[s.buttonText, { color: ink }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

type BadgeTone = "neutral" | "brand" | "warning" | "danger" | "success";
const BADGE: Record<BadgeTone, { bg: string; fg: string; edge: string }> = {
  neutral: { bg: color.muted, fg: color.inkMuted, edge: color.line },
  brand: { bg: color.brandTint, fg: color.brand, edge: color.brandEdge },
  warning: { bg: color.warningTint, fg: color.warning, edge: color.warningEdge },
  danger: { bg: color.dangerTint, fg: color.dangerInk, edge: color.dangerEdge },
  success: { bg: color.successTint, fg: color.success, edge: color.successEdge },
};

export function Badge({ label, tone = "neutral", icon: Icon }: { label: string; tone?: BadgeTone; icon?: LucideIcon }) {
  const p = BADGE[tone];
  return (
    <View style={[s.badge, { backgroundColor: p.bg, borderColor: p.edge }]}>
      {Icon ? <Icon size={12} color={p.fg} strokeWidth={2.5} /> : null}
      <Text style={[s.badgeText, { color: p.fg }]}>{label}</Text>
    </View>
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
        {needed ? <Badge label="Needed" tone="warning" /> : recorded ? <Badge label="From recording" tone="brand" icon={Mic} /> : null}
      </View>
      {hint ? <Text style={[type.hint, { marginBottom: space.sm }]}>{hint}</Text> : null}
      {children}
      {recorded && quote ? <Text style={s.quoteLine}>You said: <Text style={s.quote}>&ldquo;{quote}&rdquo;</Text></Text> : null}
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
        focused && s.inputFocused,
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
            // accessibilityState doesn't reach the web build; this tells browsers and screen readers which is picked.
            aria-checked={on}
            onPress={() => onChange(o.value)}
            style={({ pressed }) => [s.choice, !wrap && { flex: 1 }, pressed && !on && { backgroundColor: color.muted }, on && s.choiceOn]}
          >
            <Text style={[s.choiceText, on && { color: color.brand, fontFamily: font.semibold }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// An icon, a title, a short line. Tinted only enough to be noticed.
export function Notice({ tone, title, children }: { tone: "warning" | "danger" | "info" | "success"; title?: string; children: ReactNode }) {
  const p = {
    warning: { bg: color.warningTint, fg: color.warning, edge: color.warningEdge, Icon: AlertTriangle },
    danger: { bg: color.dangerTint, fg: color.dangerInk, edge: color.dangerEdge, Icon: AlertCircle },
    info: { bg: color.brandTint, fg: color.brand, edge: color.brandEdge, Icon: Info },
    success: { bg: color.successTint, fg: color.success, edge: color.successEdge, Icon: CheckCircle2 },
  }[tone];
  return (
    <View style={[s.notice, { backgroundColor: p.bg, borderColor: p.edge }]} accessibilityRole={tone === "info" || tone === "success" ? "text" : "alert"}>
      <p.Icon size={18} color={p.fg} strokeWidth={2.2} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, minWidth: 0 }}>
        {title ? <Text style={[type.label, { color: p.fg, fontFamily: font.semibold, marginBottom: 2 }]}>{title}</Text> : null}
        {typeof children === "string" ? <Text style={[type.hint, { color: color.ink }]}>{children}</Text> : children}
      </View>
    </View>
  );
}

type RowProps = {
  title: string;
  detail?: string;
  meta?: string;
  badges?: ReactNode;
  icon?: LucideIcon;
  onPress: () => void;
  last?: boolean;
  // Tints the icon so a row that needs action soon stands out when scanning the list.
  tone?: "danger" | "warning";
  // Read out after the title, since screen readers skip the badges inside a button.
  spokenNote?: string;
};

export function Row({ title, detail, meta, badges, icon: Icon, onPress, last, tone, spokenNote }: RowProps) {
  const iconTone = tone ? BADGE[tone] : undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, spokenNote, detail, meta].filter(Boolean).join(", ")}
      onPress={onPress}
      style={({ pressed }) => [s.row, last && { borderBottomWidth: 0 }, pressed && { backgroundColor: color.canvas }]}
    >
      {Icon ? (
        <View style={[s.rowIcon, iconTone && { backgroundColor: iconTone.bg, borderWidth: 1, borderColor: iconTone.edge }]}>
          <Icon size={18} color={iconTone ? iconTone.fg : color.inkMuted} strokeWidth={iconTone ? 2.4 : 2} />
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <Text style={[type.label, { fontFamily: font.semibold, flexShrink: 1 }]} numberOfLines={1}>
            {title}
          </Text>
          {meta ? <Text style={[type.small, { marginLeft: "auto" }]}>{meta}</Text> : null}
        </View>
        {detail ? (
          <Text style={[type.hint, { marginTop: 2 }]} numberOfLines={2}>
            {detail}
          </Text>
        ) : null}
        {badges ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: space.sm }}>{badges}</View> : null}
      </View>
      <ChevronRight size={18} color={color.inkFaint} />
    </Pressable>
  );
}

// A read only answer: the question, then what was said. Empty answers say so plainly.
export function Detail({ label, value, quote, last }: { label: string; value?: string; quote?: string; last?: boolean }) {
  return (
    <View style={[s.detail, last && { borderBottomWidth: 0, paddingBottom: 0, marginBottom: 0 }]}>
      <Text style={type.small}>{label}</Text>
      <Text style={[type.body, { marginTop: 2 }, !value && { color: color.inkFaint }]}>{value || "Not answered"}</Text>
      {value && quote ? <Text style={s.quoteLine}>From the recording: <Text style={s.quote}>&ldquo;{quote}&rdquo;</Text></Text> : null}
    </View>
  );
}

// A card holding tappable rows.
export function List({ children }: { children: ReactNode }) {
  return <View style={s.list}>{children}</View>;
}

// A small figure with a label, for counts at the top of a screen.
export function Stat({ label, value, tone = "neutral" }: { label: string; value: number | string; tone?: BadgeTone }) {
  const fg = tone === "neutral" ? color.ink : BADGE[tone].fg;
  return (
    <View style={s.stat}>
      <Text style={[s.statValue, { color: fg }]}>{value}</Text>
      <Text style={type.small} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

// The AideIQ mark: three spoken bars, then a written line. The app icon is the same drawing
// (scripts/icons.py).
export function Logo({ size = 40 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.24, backgroundColor: color.night, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: size * 0.07 }}>
      {[0.26, 0.54, 0.36].map((h) => (
        <View key={h} style={{ width: size * 0.09, height: size * h, borderRadius: size, backgroundColor: color.highlight }} />
      ))}
      <View style={{ width: size * 0.24, height: size * 0.09, borderRadius: size, backgroundColor: color.onNight }} />
    </View>
  );
}

// The top of a home screen: who is signed in, the house they signed in to, and the screen's name.
export function AppHeader({ title, name, role, house }: { title: string; name: string; role: string; house: string }) {
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <View style={{ marginBottom: space.xl }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, marginBottom: space.xl }}>
        <Logo size={32} />
        <Text style={[type.heading, { flex: 1 }]}>AideIQ</Text>
        <View style={s.avatar} accessibilityLabel={`Signed in as ${name}`}>
          <Text style={{ fontFamily: font.semibold, fontSize: 13, color: color.brand }}>{initials}</Text>
        </View>
      </View>
      <Text style={type.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={[type.hint, { marginTop: space.xs }]}>
        {name}  ·  {role}
      </Text>
      <HouseLine house={house} />
    </View>
  );
}

// The house someone is signed in to. Staff who cover more than one house see it on every
// screen, so nobody files a report against the wrong house.
export function HouseLine({ house }: { house: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 }} accessible accessibilityLabel={`At ${house}`}>
      <HouseIcon size={13} color={color.inkMuted} />
      <Text style={type.small} numberOfLines={1}>
        {house}
      </Text>
    </View>
  );
}

// A screen's title in the top bar, with the house underneath.
export function HeaderTitle({ title, house }: { title: string; house: string }) {
  return (
    <View>
      <Text style={{ color: color.ink, fontFamily: font.semibold, fontSize: 16 }} accessibilityRole="header" numberOfLines={1}>
        {title}
      </Text>
      <HouseLine house={house} />
    </View>
  );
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
    borderTopWidth: 1,
    borderTopColor: color.line,
    backgroundColor: color.surface,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    gap: space.sm,
  },
  shadowed: shadow,
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.xl - 4,
    marginBottom: space.lg,
    ...shadow,
  },
  button: {
    minHeight: touch,
    borderRadius: radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
  buttonSecondary: { borderWidth: 1, borderColor: color.lineStrong, backgroundColor: color.surface, ...shadow },
  buttonText: { fontFamily: font.semibold, fontSize: 16, letterSpacing: -0.1 },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
    alignSelf: "flex-start",
  },
  badgeText: { fontFamily: font.semibold, fontSize: 12, lineHeight: 16 },
  field: { marginBottom: space.xl - 4 },
  labelRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm, marginBottom: space.sm },
  error: { ...type.hint, color: color.dangerInk, marginTop: space.xs },
  input: {
    minHeight: touch,
    borderWidth: 1,
    borderColor: color.lineStrong,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    fontFamily: font.regular,
    fontSize: 16,
    color: color.ink,
    backgroundColor: color.surface,
  },
  // A 3px soft ring that doesn't change the box size.
  inputFocused: { borderColor: color.focus, boxShadow: "0 0 0 3px rgba(20, 70, 60, 0.2)" },
  inputMultiline: { minHeight: 120, paddingTop: space.md, paddingBottom: space.md, textAlignVertical: "top" },
  choiceRow: { flexDirection: "row", gap: space.sm },
  choice: {
    minHeight: touch,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  choiceOn: { borderColor: color.brand, backgroundColor: color.brandTint, boxShadow: `0 0 0 1px ${color.brand}` },
  choiceText: { fontFamily: font.medium, fontSize: 15, color: color.ink },
  notice: { flexDirection: "row", gap: space.md, borderWidth: 1, borderRadius: radius.md, padding: space.md, marginBottom: space.lg },
  quoteLine: { ...type.small, fontFamily: font.regular, lineHeight: 21, marginTop: space.sm },
  quote: { fontFamily: font.medium, color: color.ink, backgroundColor: color.highlight },
  detail: {
    paddingBottom: space.md,
    marginBottom: space.md,
    borderBottomWidth: 1,
    borderBottomColor: color.muted,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.md + 2,
    minHeight: touch + 12,
    borderBottomWidth: 1,
    borderBottomColor: color.muted,
  },
  rowIcon: { width: 36, height: 36, borderRadius: radius.sm, backgroundColor: color.muted, alignItems: "center", justifyContent: "center" },
  list: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: space.lg,
    marginBottom: space.lg,
    ...shadow,
  },
  stat: {
    flex: 1,
    minWidth: 0,
    borderTopWidth: 2,
    borderTopColor: color.brand,
    paddingTop: space.md,
  },
  statValue: { fontFamily: font.display, fontSize: 26, lineHeight: 32, letterSpacing: -0.5 },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: color.brandTint, borderWidth: 1, borderColor: color.brandEdge, alignItems: "center", justifyContent: "center" },
});
