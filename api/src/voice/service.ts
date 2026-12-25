import type { RawExtraction } from "./extract.js";

// Thrown when a speech or language call fails. The message is safe to log: it never
// contains audio, transcript text or anything the model returned. Which step failed is
// known by whoever called it, so the error doesn't carry it.
export class VoiceError extends Error {}

// Turns audio into text. Never keeps the audio.
export interface Transcriber {
  // Short and fixed, for logs. Never a key or an address.
  readonly name: string;
  transcribe(audio: Buffer, contentType: string): Promise<string>;
}

// Turns a transcript into report answers, each with its quote. Whatever it returns still
// goes through toFields, so a writer can't skip the quote check or the field validation.
export interface Writer {
  readonly name: string;
  extract(transcript: string, now: Date): Promise<RawExtraction>;
}

export type Voice = { transcriber: Transcriber; writer: Writer };
