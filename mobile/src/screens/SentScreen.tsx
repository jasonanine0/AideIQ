import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text, View } from "react-native";
import { useSignedIn } from "../auth/session";
import type { Routes } from "../navigation";
import { formatWhen } from "../report/questions";
import { color, space, type } from "../theme";
import { CheckCircle2 } from "lucide-react-native";
import { Button, HouseLine, Screen } from "../ui";

export function SentScreen({ navigation, route }: NativeStackScreenProps<Routes, "Sent">) {
  const { id, submittedAt } = route.params;
  const { me } = useSignedIn();
  return (
    <Screen footer={<Button label="Done" onPress={() => navigation.popToTop()} />}>
      <View style={{ paddingTop: space.xxl }}>
        <View
          style={{
            width: 56,
            height: 56,
            borderRadius: 28,
            backgroundColor: color.successTint,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: space.xl,
          }}
          accessible={false}
        >
          <CheckCircle2 size={28} color={color.success} strokeWidth={2.2} />
        </View>
        <Text style={type.title} accessibilityRole="header">
          Sent to your supervisor
        </Text>
        <HouseLine house={me.house_name} />
        <Text style={[type.body, { marginTop: space.md }]}>Sent {formatWhen(submittedAt)}.</Text>
        <Text style={[type.body, { marginTop: space.md, color: color.inkMuted }]}>
          You won't see this report again unless your supervisor sends it back with a question.
        </Text>
        <Text style={[type.small, { marginTop: space.xl }]}>Reference {id.slice(0, 8).toUpperCase()}</Text>
      </View>
    </Screen>
  );
}
