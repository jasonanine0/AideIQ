import "dotenv/config";
import { z } from "zod";

// Each choice for each half of voice, and the settings it can't run without.
const TRANSCRIBERS = ["azure"] as const;
const WRITERS = ["azure"] as const;
type EnvKey = "AZURE_SPEECH_ENDPOINT" | "AZURE_SPEECH_KEY" | "AZURE_OPENAI_ENDPOINT" | "AZURE_OPENAI_KEY" | "AZURE_OPENAI_DEPLOYMENT";
const TRANSCRIBER_SETTINGS: Record<(typeof TRANSCRIBERS)[number], readonly EnvKey[]> = {
  azure: ["AZURE_SPEECH_ENDPOINT", "AZURE_SPEECH_KEY"],
};
const WRITER_SETTINGS: Record<(typeof WRITERS)[number], readonly EnvKey[]> = {
  azure: ["AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_KEY", "AZURE_OPENAI_DEPLOYMENT"],
};

// The choice for one half: the one named, or the first whose own settings are partly given.
function chosen<C extends string>(
  env: Partial<Record<EnvKey, string>>, named: C | undefined, settings: Record<C, readonly EnvKey[]>,
): C | undefined {
  if (named) return named;
  return (Object.keys(settings) as C[]).find((c) => settings[c].some((k) => env[k]));
}

const Env = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().default(4000),
    DATABASE_URL: z.string().min(1),

    // 32 byte key, base64. Encrypts report fields and transcripts before they reach Postgres.
    // Generate: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
    DATA_ENCRYPTION_KEY: z.string().min(1),
    // Which key that is, stored with every encrypted value. Change it when rotating.
    DATA_ENCRYPTION_KEY_ID: z.string().regex(/^[a-z0-9]{1,16}$/).default("1"),
    // Retired keys still needed to read older reports: "id:base64key,id:base64key".
    DATA_ENCRYPTION_OLD_KEYS: z.string().optional(),

    // "password": staff sign in with email and password, run by AideIQ. No Microsoft account needed.
    // "entra": Microsoft Entra ID sign in. "dev": password sign in plus one tap demo users, local only.
    AUTH_MODE: z.enum(["password", "entra", "dev"]).default("password"),
    // Signs AideIQ's own sign in tokens in password mode. At least 32 random characters.
    AUTH_JWT_SECRET: z.string().optional(),
    ENTRA_TENANT_ID: z.string().optional(),
    ENTRA_AUDIENCE: z.string().optional(),
    DEV_JWT_SECRET: z.string().optional(),

    // Comma separated list of origins allowed to call the API.
    CORS_ORIGINS: z.string().default(""),

    // Minutes before and after a scheduled shift that staff may still log in.
    SHIFT_GRACE_MINUTES: z.coerce.number().int().min(0).default(30),

    // Voice reporting is two halves, each picked by its own setting: the transcriber turns
    // audio into text and the writer turns text into answers. Leave both halves and their
    // settings unset to run without voice; the app then asks staff to type. A half left
    // unset is Azure when any of its Azure settings are given, so a .env from before the
    // split keeps working unchanged.
    VOICE_TRANSCRIBER: z.enum(TRANSCRIBERS).optional(),
    VOICE_WRITER: z.enum(WRITERS).optional(),

    // Azure transcriber.
    // AZURE_SPEECH_ENDPOINT is the resource endpoint, for example https://aideiq-speech.cognitiveservices.azure.com
    AZURE_SPEECH_ENDPOINT: z.url().optional(),
    AZURE_SPEECH_KEY: z.string().min(1).optional(),
    // Azure writer. AZURE_OPENAI_ENDPOINT is the resource endpoint, for example https://aideiq.openai.azure.com
    AZURE_OPENAI_ENDPOINT: z.url().optional(),
    AZURE_OPENAI_KEY: z.string().min(1).optional(),
    // Name of a deployment that supports structured outputs, such as gpt-4.1-mini.
    AZURE_OPENAI_DEPLOYMENT: z.string().min(1).optional(),

    // Longest recording the API accepts, in megabytes. Ten minutes of phone audio is well under 10.
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
    LOGIN_ATTEMPTS_PER_15_MIN: z.coerce.number().int().min(1).default(20),
    RECORDINGS_PER_MINUTE: z.coerce.number().int().min(1).default(6),

    MAX_RECORDING_MB: z.coerce.number().int().min(1).max(100).default(25),
  })
  .superRefine((env, ctx) => {
    const key = Buffer.from(env.DATA_ENCRYPTION_KEY, "base64");
    if (key.length !== 32) {
      ctx.addIssue({ code: "custom", path: ["DATA_ENCRYPTION_KEY"], message: "must be 32 bytes, base64 encoded" });
    }
    if (env.AUTH_MODE === "entra" && (!env.ENTRA_TENANT_ID || !env.ENTRA_AUDIENCE)) {
      ctx.addIssue({ code: "custom", path: ["AUTH_MODE"], message: "entra mode needs ENTRA_TENANT_ID and ENTRA_AUDIENCE" });
    }
    // Half a voice setup would switch voice off without anyone noticing, so refuse to start.
    const transcriber = chosen(env, env.VOICE_TRANSCRIBER, TRANSCRIBER_SETTINGS);
    const writer = chosen(env, env.VOICE_WRITER, WRITER_SETTINGS);
    for (const [half, choice, settings] of [
      ["transcriber", transcriber, TRANSCRIBER_SETTINGS],
      ["writer", writer, WRITER_SETTINGS],
    ] as const) {
      if (!choice) continue;
      const missing = settings[choice].filter((k) => !env[k]);
      if (missing.length) {
        ctx.addIssue({ code: "custom", path: [missing[0]!], message: `voice is half configured, the ${choice} ${half} also needs ${missing.join(", ")}` });
      }
    }
    if (transcriber && !writer) {
      ctx.addIssue({ code: "custom", path: ["VOICE_WRITER"], message: "voice is half configured, a transcriber is set but no writer" });
    }
    if (writer && !transcriber) {
      ctx.addIssue({ code: "custom", path: ["VOICE_TRANSCRIBER"], message: "voice is half configured, a writer is set but no transcriber" });
    }
    if (env.AUTH_MODE === "password" && (!env.AUTH_JWT_SECRET || env.AUTH_JWT_SECRET.length < 32)) {
      ctx.addIssue({ code: "custom", path: ["AUTH_JWT_SECRET"], message: "password mode needs a secret of at least 32 characters" });
    }
    if (env.AUTH_MODE === "dev") {
      if (env.NODE_ENV === "production") {
        ctx.addIssue({ code: "custom", path: ["AUTH_MODE"], message: "dev auth is not allowed in production" });
      }
      if (!env.DEV_JWT_SECRET || env.DEV_JWT_SECRET.length < 32) {
        ctx.addIssue({ code: "custom", path: ["DEV_JWT_SECRET"], message: "dev mode needs a secret of at least 32 characters" });
      }
    }
  })
  // From here on a half is either chosen or off, never "worked out from other settings".
  .transform((env) => ({
    ...env,
    VOICE_TRANSCRIBER: chosen(env, env.VOICE_TRANSCRIBER, TRANSCRIBER_SETTINGS),
    VOICE_WRITER: chosen(env, env.VOICE_WRITER, WRITER_SETTINGS),
  }));

export type Config = z.infer<typeof Env>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  // A setting left blank in .env (KEY=) counts as not set.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v.trim() !== ""));
  const parsed = Env.safeParse(cleaned);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n  ");
    throw new Error(`Invalid configuration:\n  ${problems}`);
  }
  return parsed.data;
}

export function oldKeys(config: Config): Record<string, string> {
  return Object.fromEntries(
    (config.DATA_ENCRYPTION_OLD_KEYS ?? "")
      .split(",")
      .map((pair) => pair.trim())
      .filter(Boolean)
      .map((pair) => {
        const at = pair.indexOf(":");
        return [pair.slice(0, at), pair.slice(at + 1)];
      }),
  );
}
