import { StyleSheet, View } from "react-native";
import { color } from "../theme";

// A spoken sentence settling into written lines: what the product does, in one drawing.
// Heights are fixed so the mark is the same everywhere it appears.
const SPOKEN = [0.3, 0.62, 1, 0.46, 0.8, 0.36, 0.92, 0.55, 0.26, 0.7, 0.42, 0.2];
const WRITTEN = [1, 0.78, 0.9, 0.5];

export function VoiceToText({ height = 56 }: { height?: number }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 20, height }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", height }}>
        {SPOKEN.map((h, i) => (
          <View key={i} style={{ width: 4, height: h * height, borderRadius: 2, backgroundColor: color.highlight }} />
        ))}
      </View>
      <View style={{ flex: 1, justifyContent: "space-between", height: height * 0.72 }}>
        {WRITTEN.map((w, i) => (
          <View key={i} style={{ width: `${w * 100}%`, height: 4, borderRadius: 2, backgroundColor: i === 0 ? color.highlight : color.onNightMuted }} />
        ))}
      </View>
    </View>
  );
}

export const BARS = 32;
const QUIET = 0.05;

// Turns the microphone's decibels into a bar between nearly flat and full height. Speech close
// to a phone sits around -40 to -10, so that range gets most of the height.
export function barHeight(metering: number | undefined): number {
  if (metering === undefined || !Number.isFinite(metering)) return QUIET;
  return Math.max(QUIET, Math.min(1, (metering + 55) / 47));
}

// Keeps the newest levels, oldest first, padded with quiet so the wave always fills its width.
export function pushLevel(levels: number[], next: number): number[] {
  return [...levels, next].slice(-BARS);
}

// The last few seconds of the microphone, newest on the right, so staff can see it hears them.
export function Waveform({ levels }: { levels: number[] }) {
  const padded = [...Array<number>(Math.max(0, BARS - levels.length)).fill(QUIET), ...levels];
  return (
    <View style={s.wave} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {padded.map((h, i) => (
        <View key={i} style={[s.bar, { height: `${h * 100}%` }, h <= QUIET && { backgroundColor: color.nightLine }]} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  wave: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 72 },
  bar: { width: 5, borderRadius: 3, backgroundColor: color.highlight },
});
