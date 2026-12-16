import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";
import type { Config } from "../config.js";

// What a verified token tells us about the caller.
// A local token can also name the house picked at sign in; without one, the person's home house is used.
export type Identity = { kind: "entra"; oid: string } | { kind: "local"; userId: string; residenceId?: string };

export interface TokenVerifier {
  verify(token: string): Promise<Identity>;
}

const LOCAL_ISSUER = "aideiq";
// Long enough for a 12 hour shift. The app also signs out after 5 idle minutes.
const LOCAL_TOKEN_LIFETIME = "13h";

export function entraVerifier(tenantId: string, audience: string): TokenVerifier {
  const jwks = createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`));
  const issuer = `https://login.microsoftonline.com/${tenantId}/v2.0`;
  return {
    async verify(token) {
      const { payload } = await jwtVerify(token, jwks, { issuer, audience });
      if (typeof payload.oid !== "string") throw new Error("token has no oid claim");
      return { kind: "entra", oid: payload.oid };
    },
  };
}

// Tokens AideIQ signs itself, after an email and password sign in (or a demo sign in in dev mode).
export function localVerifier(secret: string): TokenVerifier {
  const key = new TextEncoder().encode(secret);
  return {
    async verify(token) {
      const { payload } = await jwtVerify(token, key, { issuer: LOCAL_ISSUER, algorithms: ["HS256"] });
      if (typeof payload.sub !== "string") throw new Error("token has no sub claim");
      if (payload.hid !== undefined && typeof payload.hid !== "string") throw new Error("token has a bad hid claim");
      return { kind: "local", userId: payload.sub, residenceId: payload.hid };
    },
  };
}

// `residenceId` is the house picked at sign in, as the `hid` claim.
export async function issueLocalToken(secret: string, userId: string, residenceId?: string): Promise<string> {
  return new SignJWT(residenceId ? { hid: residenceId } : {})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(LOCAL_ISSUER)
    .setIssuedAt()
    .setExpirationTime(LOCAL_TOKEN_LIFETIME)
    .sign(new TextEncoder().encode(secret));
}

// Kept for the tests and the demo sign in.
export const issueDevToken = issueLocalToken;

export function localSecret(config: Config): string {
  return config.AUTH_MODE === "dev" ? config.DEV_JWT_SECRET! : config.AUTH_JWT_SECRET!;
}

export function verifierFromConfig(config: Config): TokenVerifier {
  if (config.AUTH_MODE === "entra") return entraVerifier(config.ENTRA_TENANT_ID!, config.ENTRA_AUDIENCE!);
  return localVerifier(localSecret(config));
}
