import { NavigationContainer, DefaultTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import type { Shift, StaffMember } from "./api/types";
import { useSession } from "./auth/session";
import { AddStaffScreen } from "./screens/AddStaffScreen";
import { ChangePasswordScreen } from "./screens/ChangePasswordScreen";
import { NewReportScreen } from "./screens/NewReportScreen";
import { PilotNumbersScreen } from "./screens/PilotNumbersScreen";
import { ReportScreen } from "./screens/ReportScreen";
import { ReportsScreen } from "./screens/ReportsScreen";
import { ReviewQueueScreen } from "./screens/ReviewQueueScreen";
import { ReviewScreen } from "./screens/ReviewScreen";
import { SentScreen } from "./screens/SentScreen";
import { ShiftScreen } from "./screens/ShiftScreen";
import { ShiftsScreen } from "./screens/ShiftsScreen";
import { SignInScreen } from "./screens/SignInScreen";
import { StaffMemberScreen } from "./screens/StaffMemberScreen";
import { StaffScreen } from "./screens/StaffScreen";
import { color, font } from "./theme";
import { HeaderTitle, Loading } from "./ui";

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
  Shifts: undefined;
  // No shift means a new one, for userId when given.
  Shift: { shift?: Shift; userId?: string };
  Staff: undefined;
  AddStaff: undefined;
  StaffMember: { staff: StaffMember };
  PilotNumbers: undefined;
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
    // Every screen names the house signed in to, for staff who cover more than one.
    headerTitle: ({ children }: { children: string }) => <HeaderTitle title={children} house={state.me.house_name} />,
  };

  if (state.me.role === "supervisor") {
    return (
      <NavigationContainer theme={theme}>
        <SupervisorStack.Navigator screenOptions={headerOptions}>
          <SupervisorStack.Screen name="Queue" component={ReviewQueueScreen} options={{ headerShown: false }} />
          <SupervisorStack.Screen name="Review" component={ReviewScreen} options={{ title: "Review" }} />
          <SupervisorStack.Screen name="Shifts" component={ShiftsScreen} options={{ title: "Shifts" }} />
          <SupervisorStack.Screen name="Shift" component={ShiftScreen} options={({ route }) => ({ title: route.params?.shift ? "Change shift" : "New shift" })} />
          <SupervisorStack.Screen name="Staff" component={StaffScreen} options={{ title: "Staff" }} />
          <SupervisorStack.Screen name="AddStaff" component={AddStaffScreen} options={{ title: "Add staff" }} />
          <SupervisorStack.Screen name="StaffMember" component={StaffMemberScreen} options={{ title: "Staff account" }} />
          <SupervisorStack.Screen name="PilotNumbers" component={PilotNumbersScreen} options={{ title: "Pilot numbers" }} />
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
