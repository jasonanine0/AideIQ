import type { NativeStackNavigationOptions } from "@react-navigation/native-stack";
import { useEffect, useLayoutEffect } from "react";
import { BackHandler, Platform, Text, View } from "react-native";
import { color, radius, space, type } from "../theme";
import { Notice } from "../ui";

// The temporary password from adding a staff account or resetting one. The server keeps only
// a hash, so this is the one time anyone can read it.
export function TemporaryPassword({ password, firstName }: { password: string; firstName: string }) {
  return (
    <>
      <View style={{ borderWidth: 1, borderColor: color.brandEdge, backgroundColor: color.brandTint, borderRadius: radius.lg, padding: space.lg, marginBottom: space.lg }}>
        <Text style={type.small}>Temporary password</Text>
        <Text
          selectable
          accessibilityLabel={`Temporary password: ${password.split("").join(" ")}`}
          style={{
            fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
            fontSize: 22,
            lineHeight: 30,
            letterSpacing: 1,
            color: color.ink,
            marginTop: space.xs,
          }}
        >
          {password}
        </Text>
      </View>
      <Notice tone="warning" title="This is the only time it's shown">
        {`Hand it to ${firstName} in person, not by text or email. Once you leave this screen it can't be shown again. ${firstName} can change it from the app after signing in.`}
      </Notice>
    </>
  );
}

type CanSetOptions = { setOptions: (options: Partial<NativeStackNavigationOptions>) => void };

// While a password is on screen, the only ways out are the screen's own buttons, so a stray
// swipe or back tap can't lose it before it's been written down.
export function useNoWayBack(navigation: CanSetOptions, showing: boolean, titles: { showing: string; normal: string }) {
  useLayoutEffect(() => {
    // headerLeft is what hides the back link on the web build; the other two cover phones.
    navigation.setOptions({
      gestureEnabled: !showing,
      headerBackVisible: !showing,
      headerLeft: showing ? () => null : undefined,
      title: showing ? titles.showing : titles.normal,
    });
  }, [navigation, showing, titles.showing, titles.normal]);
  // Android's back button too.
  useEffect(() => {
    if (!showing) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [showing]);
}

export const firstName = (displayName: string) => displayName.split(" ")[0] ?? displayName;
