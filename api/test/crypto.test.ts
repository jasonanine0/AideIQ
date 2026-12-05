import { createCipheriv, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FieldCipher } from "../src/crypto.js";

const key = () => randomBytes(32).toString("base64");

describe("field encryption", () => {
  it("round trips and never stores plain text", () => {
    const c = new FieldCipher(key());
    const stored = c.encrypt("A.B. fell in the kitchen");
    expect(stored).toMatch(/^1\./);
    expect(stored).not.toContain("kitchen");
    expect(c.decrypt(stored)).toBe("A.B. fell in the kitchen");
  });

  it("reads old reports after the key is rotated", () => {
    const first = key();
    const before = new FieldCipher(first).encrypt("old report");
    const after = new FieldCipher(key(), "2", { "1": first });
    expect(after.decrypt(before)).toBe("old report");
    expect(after.isStale(before)).toBe(true);
    expect(after.encrypt("new")).toMatch(/^2\./);
  });

  it("reads values written before key ids existed", () => {
    const k = key();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", Buffer.from(k, "base64"), iv);
    const body = Buffer.concat([cipher.update("legacy", "utf8"), cipher.final()]);
    const legacy = Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
    expect(new FieldCipher(k).decrypt(legacy)).toBe("legacy");
  });

  it("refuses tampered data", () => {
    const c = new FieldCipher(key());
    const stored = c.encrypt("level B");
    const flipped = stored.slice(0, -4) + (stored.slice(-4) === "AAAA" ? "BBBB" : "AAAA");
    expect(() => c.decrypt(flipped)).toThrow();
  });

  it("says which key is missing", () => {
    const stored = new FieldCipher(key(), "7").encrypt("x");
    expect(() => new FieldCipher(key()).decrypt(stored)).toThrow(/key with id 7/);
  });
});
