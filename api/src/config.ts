import "dotenv/config";
import { z } from "zod";

const Env = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().default(4000),
    DATABASE_URL: z.string().min(1),

    // 32 byte key, base64. Encrypts report fields and transcripts before they reach Postgres.
    // Generate: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
    DATA_ENCRYPTION_KEY: z.string().min(1),

    // "entra" verifies Microsoft Entra ID tokens. "dev" issues local tokens for seeded demo users.
    AUTH_MODE: z.enum(["entra", "dev"]).default("entra"),
    ENTRA_TENANT_ID: z.string().optional(),
    ENTRA_AUDIENCE: z.string().optional(),
    DEV_JWT_SECRET: z.string().optional(),

    // Comma separated list of origins allowed to call the API.
    CORS_ORIGINS: z.string().default(""),

    // Minutes before and after a scheduled shift that staff may still log in.
    SHIFT_GRACE_MINUTES: z.coerce.number().int().min(0).default(30),
  })
  .superRefine((env, ctx) => {
    const key = Buffer.from(env.DATA_ENCRYPTION_KEY, "base64");
    if (key.length !== 32) {
      ctx.addIssue({ code: "custom", path: ["DATA_ENCRYPTION_KEY"], message: "must be 32 bytes, base64 encoded" });
    }
    if (env.AUTH_MODE === "entra" && (!env.ENTRA_TENANT_ID || !env.ENTRA_AUDIENCE)) {
      ctx.addIssue({ code: "custom", path: ["AUTH_MODE"], message: "entra mode needs ENTRA_TENANT_ID and ENTRA_AUDIENCE" });
    }
    if (env.AUTH_MODE === "dev") {
      if (env.NODE_ENV === "production") {
        ctx.addIssue({ code: "custom", path: ["AUTH_MODE"], message: "dev auth is not allowed in production" });
      }
      if (!env.DEV_JWT_SECRET || env.DEV_JWT_SECRET.length < 32) {
        ctx.addIssue({ code: "custom", path: ["DEV_JWT_SECRET"], message: "dev mode needs a secret of at least 32 characters" });
      }
    }
  });

export type Config = z.infer<typeof Env>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n  ");
    throw new Error(`Invalid configuration:\n  ${problems}`);
  }
  return parsed.data;
}
