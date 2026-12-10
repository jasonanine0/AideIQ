import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { color, font, radius, space, touch, type } from "../theme";
import { Badge } from "../ui";
import { byHeading, codesFor, findCode, type DddCode } from "./dddCodes";

const LEVEL_TONE = { "A+": "danger", A: "warning", B: "neutral" } as const;

// The supervisor picks the Circular #14 code from a list instead of typing it. Codes that fit
// the incident type staff chose come first; "Show every code" opens the rest.
export function CodePicker({ incidentType, value, onPick }: { incidentType?: string; value?: string; onPick: (code: string) => void }) {
  const fitting = codesFor(incidentType);
  const narrowed = fitting.length < codesFor(undefined).length;
  // A code already picked from outside the fitting ones would be hidden, so start with all.
  const [showAll, setShowAll] = useState(() => !!value && !!findCode(value) && !fitting.some((c) => c.code === value));
  const shown = showAll ? codesFor(undefined) : fitting;

  return (
    <View>
      <View accessibilityRole="radiogroup" style={{ gap: space.md }}>
        {byHeading(shown).map((group) => (
          <View key={group.heading} style={{ gap: space.xs }}>
            <Text style={[type.small, { textTransform: "uppercase", letterSpacing: 0.4 }]}>{group.heading}</Text>
            {group.codes.map((c) => (
              <CodeRow key={c.code} code={c} on={c.code === value} onPress={() => onPick(c.code)} />
            ))}
          </View>
        ))}
      </View>
      {narrowed ? (
        <Pressable onPress={() => setShowAll((v) => !v)} accessibilityRole="button" style={{ paddingVertical: space.md }}>
          <Text style={[type.label, { color: color.brand }]}>
            {showAll ? `Show only codes for "${incidentType}"` : "Show every code"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function CodeRow({ code, on, onPress }: { code: DddCode; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      // accessibilityState doesn't reach the web build; this tells browsers and screen readers which is picked.
      aria-checked={on}
      accessibilityLabel={`${code.code}, level ${code.level}, ${code.label}`}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: touch,
          flexDirection: "row",
          alignItems: "center",
          gap: space.md,
          paddingHorizontal: space.md,
          paddingVertical: space.sm,
          borderWidth: 1,
          borderRadius: radius.md,
          borderColor: on ? color.brand : color.line,
          backgroundColor: on ? color.brandTint : pressed ? color.muted : color.surface,
        },
      ]}
    >
      <Text style={[type.label, { width: 56, fontFamily: font.semibold, color: on ? color.brand : color.ink }]}>{code.code}</Text>
      <Text style={[type.hint, { flex: 1, color: color.ink }]}>{code.label}</Text>
      <Badge label={code.level} tone={LEVEL_TONE[code.level]} />
    </Pressable>
  );
}
