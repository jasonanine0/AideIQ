import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text, View } from "react-native";
import type { Routes } from "../navigation";
import { formatWhen } from "../report/questions";
import { color, space, type } from "../theme";
import { Button, Screen } from "../ui";

export function SentScreen({ navigation, route }: NativeStackScreenProps<Routes, "Sent">) {
  const { id, submittedAt } = route.params;
  return (
    <Screen footer={<Button label="Done" onPress={() => navigation.popToTop()} />}>
      <View style={{ paddingTop: space.xxl }}>
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 24,
            backgroundColor: color.brandTint,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: space.xl,
          }}
          accessible={false}
        >
          <Text style={{ fontSize: 24, color: color.brand, fontWeight: "700" }}>✓</Text>
        </View>
        <Text style={type.title} accessibilityRole="header">
          Sent to your supervisor
        </Text>
        <Text style={[type.body, { marginTop: space.md }]}>Sent {formatWhen(submittedAt)}.</Text>
        <Text style={[type.body, { marginTop: space.md, color: color.inkMuted }]}>
          You won't see this report again unless your supervisor sends it back with a question.
        </Text>
        <Text style={[type.small, { marginTop: space.xl }]}>Reference {id.slice(0, 8).toUpperCase()}</Text>
      </View>
    </Screen>
  );
}
