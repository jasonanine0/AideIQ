import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";
import type { Config } from "../config.js";

// What a verified token tells us about the caller.
export type Identity = { kind: "entra"; oid: string } | { kind: "dev"; userId: string };

export interface TokenVerifier {
  verify(token: string): Promise<Identity>;
}

const DEV_ISSUER = "aideiq-dev";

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

export function devVerifier(secret: string): TokenVerifier {
  const key = new TextEncoder().encode(secret);
  return {
    async verify(token) {
      const { payload } = await jwtVerify(token, key, { issuer: DEV_ISSUER, algorithms: ["HS256"] });
      if (typeof payload.sub !== "string") throw new Error("token has no sub claim");
      return { kind: "dev", userId: payload.sub };
    },
  };
}

export async function issueDevToken(secret: string, userId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(DEV_ISSUER)
    .setIssuedAt()
    .setExpirationTime("8h")
    .sign(new TextEncoder().encode(secret));
}

export function verifierFromConfig(config: Config): TokenVerifier {
  if (config.AUTH_MODE === "dev") return devVerifier(config.DEV_JWT_SECRET!);
  return entraVerifier(config.ENTRA_TENANT_ID!, config.ENTRA_AUDIENCE!);
}
