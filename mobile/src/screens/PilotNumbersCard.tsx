import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChartColumn } from "lucide-react-native";
import { useCallback, useState } from "react";
import { Text } from "react-native";
import type { PilotNumbers } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { SupervisorRoutes } from "../navigation";
import { pilotSummary } from "../review/pilot";
import { space, type } from "../theme";
import { Button, Section } from "../ui";

// The pilot numbers in one line on the review list, and the way into the full screen.
export function PilotNumbersCard() {
  const { api, handleAuthError } = useSignedIn();
  const navigation = useNavigation<NativeStackNavigationProp<SupervisorRoutes>>();
  const [numbers, setNumbers] = useState<PilotNumbers>();

  useFocusEffect(
    useCallback(() => {
      api.pilotNumbers().then(setNumbers).catch((e) => void handleAuthError(e));
    }, [api, handleAuthError]),
  );

  if (!numbers) return null;
  return (
    <Section title="Pilot numbers" icon={ChartColumn} description="How quickly reports reach you, and how many need a second go.">
      <Text style={[type.body, { marginBottom: space.lg }]}>{pilotSummary(numbers)}</Text>
      <Button kind="secondary" icon={ChartColumn} label="See pilot numbers" onPress={() => navigation.navigate("PilotNumbers")} />
    </Section>
  );
}
