import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, View } from "react-native";
import { api, ApiError, type Api } from "../api/client";
import type { Me } from "../api/types";
import { forgetLocation } from "./location";
import { tokenStore } from "./storage";

export const IDLE_LIMIT_MS = 5 * 60_000;

export type SignOutReason = "idle" | "expired" | "off_shift" | "off_site";

type State =
  | { kind: "loading" }
  | { kind: "signed_out"; reason?: SignOutReason }
  | { kind: "signed_in"; me: Me; api: Api };

type Session = {
  state: State;
  // `throwOffShift` lets the house picker say which house has no shift, instead of signing out.
  signIn: (token: string, options?: { throwOffShift?: boolean }) => Promise<void>;
  signOut: (reason?: SignOutReason) => Promise<void>;
  // Screens call this when the API says the session is no longer valid.
  handleAuthError: (e: unknown) => boolean;
};

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const lastActive = useRef(Date.now());

  const signOut = useCallback(async (reason?: SignOutReason) => {
    await tokenStore.clear();
    forgetLocation();
    setState({ kind: "signed_out", reason });
  }, []);

  const signIn = useCallback(
    async (token: string, options?: { throwOffShift?: boolean }) => {
      const client = api(token);
      try {
        const me = await client.me();
        await tokenStore.set(token);
        lastActive.current = Date.now();
        setState({ kind: "signed_in", me, api: client });
      } catch (e) {
        if (e instanceof ApiError && e.code === "off_shift" && !options?.throwOffShift) return signOut("off_shift");
        throw e;
      }
    },
    [signOut],
  );

  const handleAuthError = useCallback(
    (e: unknown) => {
      if (!(e instanceof ApiError)) return false;
      if (e.status === 401) void signOut("expired");
      else if (e.code === "off_shift") void signOut("off_shift");
      else if (e.code === "off_site") void signOut("off_site");
      else return false;
      return true;
    },
    [signOut],
  );

  // Restore a saved session on launch.
  useEffect(() => {
    tokenStore.get().then(async (token) => {
      if (!token) return setState({ kind: "signed_out" });
      try {
        await signIn(token);
      } catch {
        await signOut("expired");
      }
    });
  }, [signIn, signOut]);

  // Sign out after five idle minutes, including time spent in the background.
  useEffect(() => {
    if (state.kind !== "signed_in") return;
    const check = () => {
      if (Date.now() - lastActive.current > IDLE_LIMIT_MS) void signOut("idle");
    };
    const timer = setInterval(check, 15_000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && check());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [state.kind, signOut]);

  const value = useMemo(() => ({ state, signIn, signOut, handleAuthError }), [state, signIn, signOut, handleAuthError]);

  return (
    <Ctx.Provider value={value}>
      {/* Any touch or key press counts as activity. Returning false lets the touch carry on as normal. */}
      <View
        style={{ flex: 1 }}
        onStartShouldSetResponderCapture={() => {
          lastActive.current = Date.now();
          return false;
        }}
        onKeyDownCapture={() => {
          lastActive.current = Date.now();
        }}
      >
        {children}
      </View>
    </Ctx.Provider>
  );
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}

export function useSignedIn() {
  const s = useSession();
  if (s.state.kind !== "signed_in") throw new Error("not signed in");
  return { ...s, me: s.state.me, api: s.state.api };
}
