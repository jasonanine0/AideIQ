import type { Config } from "../config.js";
import { EXTRACTION_SCHEMA, extractionPrompt, type RawExtraction } from "./extract.js";

// Thrown when a speech or language call fails. The message is safe to log: it never
// contains audio, transcript text or anything the model returned.
export class VoiceError extends Error {
  constructor(
    readonly stage: "transcribe" | "extract",
    message: string,
  ) {
    super(message);
  }
}

export interface VoiceService {
  transcribe(audio: Buffer, contentType: string): Promise<string>;
  extract(transcript: string, now: Date): Promise<RawExtraction>;
}

const SPEECH_API_VERSION = "2025-10-15";

// Azure AI Speech fast transcription, then Azure OpenAI with a strict JSON schema.
// Both services are covered by Microsoft's HIPAA business associate agreement when the
// agency's Azure subscription is set up for it. Nothing here keeps the audio.
export class AzureVoiceService implements VoiceService {
  constructor(
    private readonly speechEndpoint: string,
    private readonly speechKey: string,
    private readonly openaiEndpoint: string,
    private readonly openaiKey: string,
    private readonly deployment: string,
  ) {}

  async transcribe(audio: Buffer, contentType: string): Promise<string> {
    const form = new FormData();
    form.append("audio", new Blob([new Uint8Array(audio)], { type: contentType }), "recording");
    form.append("definition", JSON.stringify({ locales: ["en-US"], profanityFilterMode: "None" }));

    const url = `${trimSlash(this.speechEndpoint)}/speechtotext/transcriptions:transcribe?api-version=${SPEECH_API_VERSION}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Ocp-Apim-Subscription-Key": this.speechKey },
        body: form,
        signal: AbortSignal.timeout(90_000),
      });
    } catch (err) {
      throw new VoiceError("transcribe", `speech service unreachable: ${(err as Error).name}`);
    }
    if (!res.ok) throw new VoiceError("transcribe", `speech service returned ${res.status}`);

    const body = (await res.json()) as { combinedPhrases?: { text?: string }[] };
    return (body.combinedPhrases ?? []).map((p) => p.text ?? "").join(" ").trim();
  }

  async extract(transcript: string, now: Date): Promise<RawExtraction> {
    const url = `${trimSlash(this.openaiEndpoint)}/openai/v1/chat/completions`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "api-key": this.openaiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.deployment,
          temperature: 0,
          messages: [
            { role: "system", content: extractionPrompt(now) },
            { role: "user", content: transcript },
          ],
          response_format: {
            type: "json_schema",
            json_schema: { name: "incident_report", strict: true, schema: EXTRACTION_SCHEMA },
          },
        }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      throw new VoiceError("extract", `language service unreachable: ${(err as Error).name}`);
    }
    if (!res.ok) throw new VoiceError("extract", `language service returned ${res.status}`);

    const body = (await res.json()) as { choices?: { message?: { content?: string; refusal?: string } }[] };
    const message = body.choices?.[0]?.message;
    if (!message?.content) throw new VoiceError("extract", message?.refusal ? "language service refused" : "empty response");
    try {
      return JSON.parse(message.content) as RawExtraction;
    } catch {
      throw new VoiceError("extract", "response was not valid JSON");
    }
  }
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

// Voice is optional. Without all five settings the record endpoint answers 503 and the
// app tells staff to type instead. There is no offline or pretend mode.
export function voiceFromConfig(config: Config): VoiceService | null {
  const { AZURE_SPEECH_ENDPOINT, AZURE_SPEECH_KEY, AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_KEY, AZURE_OPENAI_DEPLOYMENT } = config;
  if (!AZURE_SPEECH_ENDPOINT || !AZURE_SPEECH_KEY || !AZURE_OPENAI_ENDPOINT || !AZURE_OPENAI_KEY || !AZURE_OPENAI_DEPLOYMENT) {
    return null;
  }
  return new AzureVoiceService(AZURE_SPEECH_ENDPOINT, AZURE_SPEECH_KEY, AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_KEY, AZURE_OPENAI_DEPLOYMENT);
}
