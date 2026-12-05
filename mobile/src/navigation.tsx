import { NavigationContainer, DefaultTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useSession } from "./auth/session";
import { ChangePasswordScreen } from "./screens/ChangePasswordScreen";
import { NewReportScreen } from "./screens/NewReportScreen";
import { ReportScreen } from "./screens/ReportScreen";
import { ReportsScreen } from "./screens/ReportsScreen";
import { ReviewQueueScreen } from "./screens/ReviewQueueScreen";
import { ReviewScreen } from "./screens/ReviewScreen";
import { SentScreen } from "./screens/SentScreen";
import { SignInScreen } from "./screens/SignInScreen";
import { color, font } from "./theme";
import { Loading } from "./ui";

export type Routes = {
  Reports: undefined;
  NewReport: undefined;
  Report: { id: string };
  Sent: { id: string; submittedAt: string };
  Password: undefined;
};

export type SupervisorRoutes = {
  Queue: undefined;
  Review: { id: string };
  Password: undefined;
};

const Stack = createNativeStackNavigator<Routes>();
const SupervisorStack = createNativeStackNavigator<SupervisorRoutes>();

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, primary: color.brand, background: color.canvas, card: color.surface, text: color.ink, border: color.line },
};

export function RootNavigator() {
  const { state } = useSession();

  if (state.kind === "loading") return <Loading />;
  if (state.kind === "signed_out") return <SignInScreen reason={state.reason} />;

  const headerOptions = {
    headerTintColor: color.ink,
    headerTitleStyle: { color: color.ink, fontFamily: font.semibold, fontSize: 16 },
    headerStyle: { backgroundColor: color.surface },
    headerShadowVisible: true,
    headerBackTitle: "Back",
  };

  if (state.me.role === "supervisor") {
    return (
      <NavigationContainer theme={theme}>
        <SupervisorStack.Navigator screenOptions={headerOptions}>
          <SupervisorStack.Screen name="Queue" component={ReviewQueueScreen} options={{ headerShown: false }} />
          <SupervisorStack.Screen name="Review" component={ReviewScreen} options={{ title: "Review" }} />
          <SupervisorStack.Screen name="Password" options={{ title: "Password" }}>
            {({ navigation }) => <ChangePasswordScreen onDone={() => navigation.goBack()} />}
          </SupervisorStack.Screen>
        </SupervisorStack.Navigator>
      </NavigationContainer>
    );
  }

  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={headerOptions}>
        <Stack.Screen name="Reports" component={ReportsScreen} options={{ headerShown: false }} />
        <Stack.Screen name="NewReport" component={NewReportScreen} options={{ title: "New report" }} />
        <Stack.Screen name="Report" component={ReportScreen} options={{ title: "Report" }} />
        <Stack.Screen name="Sent" component={SentScreen} options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="Password" options={{ title: "Password" }}>
          {({ navigation }) => <ChangePasswordScreen onDone={() => navigation.goBack()} />}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
}
