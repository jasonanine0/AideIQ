import { useEffect, useRef } from "react";
import { AppState } from "react-native";

// Runs `run` every `ms` while `enabled` and the app is in front. It pauses in the background,
// where nobody would see the result, and runs once straight away on coming back.
export function useEvery(run: () => void, ms: number, enabled: boolean) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  }, [run]);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      timer ??= setInterval(() => latest.current(), ms);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
    };

    if (AppState.currentState !== "background" && AppState.currentState !== "inactive") start();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        if (!timer) latest.current();
        start();
      } else {
        stop();
      }
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [ms, enabled]);
}
