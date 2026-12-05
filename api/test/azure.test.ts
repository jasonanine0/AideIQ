import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AzureVoiceService, VoiceError } from "../src/voice/azure.js";
import { EXTRACTION_SCHEMA } from "../src/voice/extract.js";

// A local server standing in for Azure, so we can check exactly what we send.
type Seen = { method?: string; url?: string; headers: IncomingMessage["headers"]; body: Buffer };
let seen: Seen[] = [];
let reply: (url: string) => { status: number; body: unknown } = () => ({ status: 500, body: {} });
let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      const r = reply(req.url ?? "");
      res.writeHead(r.status, { "content-type": "application/json" }).end(JSON.stringify(r.body));
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

const service = () => new AzureVoiceService(`${base}/`, "speech-key", base, "openai-key", "gpt-4.1-mini");

describe("Azure speech", () => {
  it("posts the audio as multipart with the documented fields", async () => {
    seen = [];
    reply = () => ({ status: 200, body: { combinedPhrases: [{ text: "Hello there." }], phrases: [] } });
    const text = await service().transcribe(Buffer.from("WAVDATA"), "audio/wav");
    expect(text).toBe("Hello there.");
    const req = seen[0]!;
    expect(req.method).toBe("POST");
    expect(req.url).toBe("/speechtotext/transcriptions:transcribe?api-version=2025-10-15");
    expect(req.headers["ocp-apim-subscription-key"]).toBe("speech-key");
    expect(req.headers["content-type"]).toMatch(/^multipart\/form-data; boundary=/);
    const body = req.body.toString();
    expect(body).toMatch(/name="audio"; filename="recording"/);
    expect(body).toContain("WAVDATA");
    expect(body).toMatch(/name="definition"/);
    expect(body).toContain('"locales":["en-US"]');
  });

  it("fails loudly on an error status", async () => {
    reply = () => ({ status: 401, body: { error: "bad key" } });
    await expect(service().transcribe(Buffer.from("x"), "audio/wav")).rejects.toThrow(VoiceError);
  });
});

describe("Azure OpenAI", () => {
  it("asks for strict JSON matching the schema", async () => {
    seen = [];
    reply = () => ({ status: 200, body: { choices: [{ message: { content: '{"location":"Van"}' } }] } });
    const out = await service().extract("It happened in the van.", new Date("2026-11-04T21:00:00Z"));
    expect(out).toEqual({ location: "Van" });
    const req = seen[0]!;
    expect(req.url).toBe("/openai/v1/chat/completions");
    expect(req.headers["api-key"]).toBe("openai-key");
    const sent = JSON.parse(req.body.toString());
    expect(sent.model).toBe("gpt-4.1-mini");
    expect(sent.response_format.json_schema.strict).toBe(true);
    expect(sent.messages[0].content).toContain("2026-11-04");
    expect(sent.messages[1].content).toBe("It happened in the van.");
  });

  it("refuses a schema that strict mode would reject", () => {
    // Strict mode needs every property required and no extra keys.
    expect([...EXTRACTION_SCHEMA.required].sort()).toEqual(Object.keys(EXTRACTION_SCHEMA.properties).sort());
    expect(EXTRACTION_SCHEMA.additionalProperties).toBe(false);
    expect(JSON.stringify(EXTRACTION_SCHEMA)).not.toMatch(/minLength|maxLength|pattern|format/);
  });

  it("fails loudly when the model refuses or returns nothing", async () => {
    reply = () => ({ status: 200, body: { choices: [{ message: { content: null, refusal: "no" } }] } });
    await expect(service().extract("x", new Date())).rejects.toThrow(VoiceError);
    reply = () => ({ status: 200, body: { choices: [{ message: { content: "not json" } }] } });
    await expect(service().extract("x", new Date())).rejects.toThrow(VoiceError);
  });
});
