import { NavigationContainer, DefaultTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Text, View } from "react-native";
import { useSession } from "./auth/session";
import { NewReportScreen } from "./screens/NewReportScreen";
import { ReportScreen } from "./screens/ReportScreen";
import { ReportsScreen } from "./screens/ReportsScreen";
import { SentScreen } from "./screens/SentScreen";
import { SignInScreen } from "./screens/SignInScreen";
import { color, space, type } from "./theme";
import { Button, Loading } from "./ui";

export type Routes = {
  Reports: undefined;
  NewReport: undefined;
  Report: { id: string };
  Sent: { id: string; submittedAt: string };
};

const Stack = createNativeStackNavigator<Routes>();

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, primary: color.brand, background: color.canvas, card: color.surface, text: color.ink, border: color.line },
};

export function RootNavigator() {
  const { state, signOut } = useSession();

  if (state.kind === "loading") return <Loading />;
  if (state.kind === "signed_out") return <SignInScreen reason={state.reason} />;

  // The supervisor review screens are the next build step. Say so plainly rather than
  // showing a staff screen they can't use.
  if (state.me.role === "supervisor") {
    return (
      <View style={{ flex: 1, padding: space.xl, justifyContent: "center", backgroundColor: color.canvas }}>
        <Text style={type.title}>Supervisor review isn't in this build yet</Text>
        <Text style={[type.body, { marginVertical: space.lg, color: color.inkMuted }]}>
          This version covers the staff side: starting, filling in and sending a report. Sign in as a staff member to try it.
        </Text>
        <Button label="Sign out" kind="secondary" onPress={() => void signOut()} />
      </View>
    );
  }

  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator
        screenOptions={{ headerTintColor: color.brand, headerTitleStyle: { color: color.ink }, headerShadowVisible: false, headerBackTitle: "Back" }}
      >
        <Stack.Screen name="Reports" component={ReportsScreen} options={{ headerShown: false }} />
        <Stack.Screen name="NewReport" component={NewReportScreen} options={{ title: "New report" }} />
        <Stack.Screen name="Report" component={ReportScreen} options={{ title: "Report" }} />
        <Stack.Screen name="Sent" component={SentScreen} options={{ headerShown: false, gestureEnabled: false }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
