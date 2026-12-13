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

// Small private values the app keeps between launches, such as answers that couldn't be saved yet.
export type KeyValue = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};

// Same rule as the token: the keychain on a phone, memory only in the browser.
const inMemory = new Map<string, string>();
export const deviceStore: KeyValue =
  Platform.OS === "web"
    ? {
        get: async (key) => inMemory.get(key) ?? null,
        set: async (key, value) => void inMemory.set(key, value),
        remove: async (key) => void inMemory.delete(key),
      }
    : {
        get: (key) => SecureStore.getItemAsync(key),
        set: (key, value) => SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
        remove: (key) => SecureStore.deleteItemAsync(key),
      };

// Whether what's in deviceStore survives the app closing. False in the browser.
export const deviceStoreLasts = Platform.OS !== "web";
