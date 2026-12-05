import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const KEY = "aideiq.session";

// On phones the token lives in the OS keychain. On the web demo it is kept in memory only,
// so closing the tab signs you out and nothing sits in browser storage.
let memory: string | null = null;

export const tokenStore = {
  async get(): Promise<string | null> {
    if (Platform.OS === "web") return memory;
    return SecureStore.getItemAsync(KEY);
  },
  async set(token: string): Promise<void> {
    if (Platform.OS === "web") {
      memory = token;
      return;
    }
    await SecureStore.setItemAsync(KEY, token, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  },
  async clear(): Promise<void> {
    memory = null;
    if (Platform.OS !== "web") await SecureStore.deleteItemAsync(KEY);
  },
};
