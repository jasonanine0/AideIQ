import { EXTRACTION_SCHEMA, extractionPrompt, type RawExtraction } from "./extract.js";
import { VoiceError, type Transcriber, type Writer } from "./service.js";

// Both Azure services are covered by Microsoft's HIPAA business associate agreement when
// the agency's Azure subscription is set up for it. Nothing here keeps the audio.

const SPEECH_API_VERSION = "2025-10-15";

// Azure AI Speech fast transcription.
export class AzureTranscriber implements Transcriber {
  readonly name = "azure";

  constructor(
    private readonly speechEndpoint: string,
    private readonly speechKey: string,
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
      throw new VoiceError(`speech service unreachable: ${(err as Error).name}`);
    }
    if (!res.ok) throw new VoiceError(`speech service returned ${res.status}`);

    const body = (await res.json()) as { combinedPhrases?: { text?: string }[] };
    return (body.combinedPhrases ?? []).map((p) => p.text ?? "").join(" ").trim();
  }
}

// Azure OpenAI chat completions with a strict JSON schema.
export class AzureWriter implements Writer {
  readonly name = "azure";

  constructor(
    private readonly openaiEndpoint: string,
    private readonly openaiKey: string,
    private readonly deployment: string,
  ) {}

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
      throw new VoiceError(`language service unreachable: ${(err as Error).name}`);
    }
    if (!res.ok) throw new VoiceError(`language service returned ${res.status}`);

    const body = (await res.json()) as { choices?: { message?: { content?: string; refusal?: string } }[] };
    const message = body.choices?.[0]?.message;
    if (!message?.content) throw new VoiceError(message?.refusal ? "language service refused" : "empty response");
    try {
      return JSON.parse(message.content) as RawExtraction;
    } catch {
      throw new VoiceError("response was not valid JSON");
    }
  }
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}
