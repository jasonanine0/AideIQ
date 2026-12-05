import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// AES-256-GCM. Stored format: "<key id>." + base64(iv[12] | tag[16] | ciphertext).
// Postgres on Azure also encrypts the disk; this layer means a leaked database dump or
// backup still shows no client details.
//
// Every value records which key encrypted it, so the key can be rotated: put the new key in
// DATA_ENCRYPTION_KEY with a new DATA_ENCRYPTION_KEY_ID, move the old one into
// DATA_ENCRYPTION_OLD_KEYS, and old reports still open. Values written before key ids existed
// have no prefix and are read with key id 1.

const ID = /^[a-z0-9]{1,16}$/;

export class FieldCipher {
  private readonly keys = new Map<string, Buffer>();

  constructor(
    base64Key: string,
    private readonly currentId = "1",
    oldKeys: Record<string, string> = {},
  ) {
    for (const [id, key] of [...Object.entries(oldKeys), [currentId, base64Key] as const]) {
      if (!ID.test(id)) throw new Error("encryption key ids are 1 to 16 lowercase letters or digits");
      const buf = Buffer.from(key, "base64");
      if (buf.length !== 32) throw new Error(`encryption key ${id} must be 32 bytes`);
      this.keys.set(id, buf);
    }
  }

  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.keys.get(this.currentId)!, iv);
    const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return `${this.currentId}.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64")}`;
  }

  decrypt(stored: string): string {
    const dot = stored.indexOf(".");
    const id = dot > 0 && ID.test(stored.slice(0, dot)) ? stored.slice(0, dot) : "1";
    const key = this.keys.get(id);
    if (!key) throw new Error(`no encryption key with id ${id}; add it to DATA_ENCRYPTION_OLD_KEYS`);
    const raw = Buffer.from(dot > 0 ? stored.slice(dot + 1) : stored, "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  }

  // True when a value was written with an older key and should be rewritten.
  isStale(stored: string): boolean {
    return !stored.startsWith(`${this.currentId}.`);
  }

  encryptJson(value: unknown): string {
    return this.encrypt(JSON.stringify(value));
  }

  decryptJson<T>(stored: string): T {
    return JSON.parse(this.decrypt(stored)) as T;
  }
}
