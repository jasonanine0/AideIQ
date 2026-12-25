import type { Config } from "../config.js";
import { AzureTranscriber, AzureWriter } from "./azure.js";
import type { Transcriber, Voice, Writer } from "./service.js";

// Voice is optional. With neither half chosen the record endpoint answers 503 and the app
// tells staff to type instead. There is no offline or pretend mode. config.ts refuses to
// start with only one half, so this never returns a transcriber without a writer.
export function voiceFromConfig(config: Config): Voice | null {
  const transcriber = transcriberFromConfig(config);
  const writer = writerFromConfig(config);
  return transcriber && writer ? { transcriber, writer } : null;
}

function transcriberFromConfig(config: Config): Transcriber | null {
  switch (config.VOICE_TRANSCRIBER) {
    case "azure":
      return new AzureTranscriber(config.AZURE_SPEECH_ENDPOINT!, config.AZURE_SPEECH_KEY!);
    default:
      return null;
  }
}

function writerFromConfig(config: Config): Writer | null {
  switch (config.VOICE_WRITER) {
    case "azure":
      return new AzureWriter(config.AZURE_OPENAI_ENDPOINT!, config.AZURE_OPENAI_KEY!, config.AZURE_OPENAI_DEPLOYMENT!);
    default:
      return null;
  }
}
