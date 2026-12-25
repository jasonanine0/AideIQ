import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { AzureTranscriber, AzureWriter } from "../src/voice/azure.js";
import { voiceFromConfig } from "../src/voice/pick.js";

const BASE = {
  DATABASE_URL: "postgres://localhost/x",
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  AUTH_MODE: "dev",
  DEV_JWT_SECRET: "a-dev-secret-that-is-at-least-32-chars",
};
const AZURE = {
  AZURE_SPEECH_ENDPOINT: "https://s.cognitiveservices.azure.com",
  AZURE_SPEECH_KEY: "speech-key",
  AZURE_OPENAI_ENDPOINT: "https://o.openai.azure.com",
  AZURE_OPENAI_KEY: "openai-key",
  AZURE_OPENAI_DEPLOYMENT: "gpt-4.1-mini",
};

describe("picking the transcriber and the writer", () => {
  it("builds the Azure transcriber and the Azure writer from their settings", () => {
    const voice = voiceFromConfig(loadConfig({ ...BASE, ...AZURE }))!;
    expect(voice.transcriber).toBeInstanceOf(AzureTranscriber);
    expect(voice.writer).toBeInstanceOf(AzureWriter);
  });

  it("names each one in a way that is safe to log", () => {
    const voice = voiceFromConfig(loadConfig({ ...BASE, ...AZURE }))!;
    expect(voice.transcriber.name).toBe("azure");
    expect(voice.writer.name).toBe("azure");
  });

  it("gives no voice at all when neither half is set", () => {
    expect(voiceFromConfig(loadConfig(BASE))).toBeNull();
  });

  it("keeps the report routes free of any one provider, so a new one needs no change there", () => {
    const routes = readFileSync(new URL("../src/reports/routes.ts", import.meta.url), "utf8");
    const imports = routes.match(/^import .*$/gm) ?? [];
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((line) => /voice\/(?!service|extract)/.test(line))).toEqual([]);
  });
});
