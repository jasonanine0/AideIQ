import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const BASE = {
  DATABASE_URL: "postgres://localhost/x",
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  AUTH_MODE: "dev",
  DEV_JWT_SECRET: "a-dev-secret-that-is-at-least-32-chars",
};
const VOICE = {
  AZURE_SPEECH_ENDPOINT: "https://s.cognitiveservices.azure.com",
  AZURE_SPEECH_KEY: "k",
  AZURE_OPENAI_ENDPOINT: "https://o.openai.azure.com",
  AZURE_OPENAI_KEY: "k",
  AZURE_OPENAI_DEPLOYMENT: "gpt-4.1-mini",
};

describe("voice settings", () => {
  it("treats blank values from .env as not set", () => {
    const blank = Object.fromEntries(Object.keys(VOICE).map((k) => [k, ""]));
    expect(loadConfig({ ...BASE, ...blank }).AZURE_SPEECH_KEY).toBeUndefined();
  });

  it("accepts all five", () => {
    expect(loadConfig({ ...BASE, ...VOICE }).AZURE_OPENAI_DEPLOYMENT).toBe("gpt-4.1-mini");
  });

  it("refuses to start half configured, so voice never switches off by accident", () => {
    expect(() => loadConfig({ ...BASE, ...VOICE, AZURE_OPENAI_KEY: "" })).toThrow(/half configured.*AZURE_OPENAI_KEY/);
  });
});
