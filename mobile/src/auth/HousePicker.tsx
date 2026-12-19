import { useState } from "react";
import { Text, View } from "react-native";
import type { HouseChoice } from "../api/types";
import { space, type } from "../theme";
import { House } from "lucide-react-native";
import { Button, List, Notice, Row } from "../ui";

type Props = {
  houses: HouseChoice[];
  homeId: string;
  // Signs in to the house. Resolves to a message to show when that didn't work, so they can pick again.
  onPick: (house: HouseChoice) => Promise<string | undefined>;
  onBack: () => void;
};

// Asked after the right password, only of staff set up for more than one house.
export function HousePicker({ houses, homeId, onPick, onBack }: Props) {
  const [busy, setBusy] = useState<HouseChoice>();
  const [error, setError] = useState<string>();

  const pick = async (house: HouseChoice) => {
    if (busy) return;
    setBusy(house);
    setError(undefined);
    const problem = await onPick(house);
    setBusy(undefined);
    setError(problem);
  };

  return (
    <View>
      <Text style={[type.title, { marginBottom: space.xs }]} accessibilityRole="header">
        Which house are you at?
      </Text>
      <Text style={[type.hint, { marginBottom: space.xl }]}>
        You'll see that house's clients and reports. To switch later, sign out and sign in again.
      </Text>
      {error ? <Notice tone="warning">{error}</Notice> : null}
      <List>
        {houses.map((h, i) => (
          <Row
            key={h.id}
            icon={House}
            last={i === houses.length - 1}
            title={h.name}
            meta={h.id === homeId ? "Home house" : undefined}
            detail={busy?.id === h.id ? "Signing in…" : undefined}
            onPress={() => void pick(h)}
          />
        ))}
      </List>
      <View style={{ marginTop: space.lg }}>
        <Button label="Back" kind="quiet" onPress={onBack} disabled={busy !== undefined} />
      </View>
    </View>
  );
}
