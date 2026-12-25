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

  it("picks Azure for both halves from the Azure settings alone, as before the split", () => {
    const config = loadConfig({ ...BASE, ...VOICE });
    expect(config.VOICE_TRANSCRIBER).toBe("azure");
    expect(config.VOICE_WRITER).toBe("azure");
  });

  it("leaves both halves off when nothing is set", () => {
    const config = loadConfig(BASE);
    expect(config.VOICE_TRANSCRIBER).toBeUndefined();
    expect(config.VOICE_WRITER).toBeUndefined();
  });

  it("accepts each half named outright", () => {
    const config = loadConfig({ ...BASE, ...VOICE, VOICE_TRANSCRIBER: "azure", VOICE_WRITER: "azure" });
    expect(config.VOICE_TRANSCRIBER).toBe("azure");
    expect(config.VOICE_WRITER).toBe("azure");
  });

  it("checks each half needs only its own settings", () => {
    const speechOnly = { AZURE_SPEECH_ENDPOINT: VOICE.AZURE_SPEECH_ENDPOINT, AZURE_SPEECH_KEY: VOICE.AZURE_SPEECH_KEY };
    // The transcriber is complete; the error is only about the missing writer.
    expect(() => loadConfig({ ...BASE, ...speechOnly })).toThrow(/a transcriber is set but no writer/);
    expect(() => loadConfig({ ...BASE, ...speechOnly })).not.toThrow(/AZURE_SPEECH/);
  });

  it("refuses a writer with no transcriber", () => {
    const writerOnly = { AZURE_OPENAI_ENDPOINT: VOICE.AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_KEY: "k", AZURE_OPENAI_DEPLOYMENT: "gpt-4.1-mini" };
    expect(() => loadConfig({ ...BASE, ...writerOnly })).toThrow(/a writer is set but no transcriber/);
  });

  it("refuses a half named without the settings it needs", () => {
    expect(() => loadConfig({ ...BASE, VOICE_TRANSCRIBER: "azure", VOICE_WRITER: "azure" }))
      .toThrow(/azure transcriber also needs AZURE_SPEECH_ENDPOINT, AZURE_SPEECH_KEY[\s\S]*azure writer also needs AZURE_OPENAI_ENDPOINT/);
  });

  it("refuses a choice it doesn't know", () => {
    expect(() => loadConfig({ ...BASE, ...VOICE, VOICE_WRITER: "someone-else" })).toThrow(/VOICE_WRITER/);
  });
});
