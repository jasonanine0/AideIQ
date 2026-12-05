import { describe, expect, it } from "vitest";
import { TranscriptIndex, isWeak, normalize } from "../src/voice/evidence.js";

const said = "At about 2:30, A.B. tripped on the hallway rug. She wasn't hurt; I put ice on her knee. Guardian called at 3:10.";
const idx = new TranscriptIndex(said);
const found = (q: string) => {
  const at = idx.find(q);
  return at ? said.slice(at.start, at.end) : null;
};

describe("quote matching", () => {
  it("ignores case and punctuation", () => expect(found("tripped on the Hallway rug")).toBe("tripped on the hallway rug"));
  it("keeps times whole", () => {
    expect(found("about 2:30")).toBe("about 2:30");
    expect(found("about 2")).toBeNull();
  });
  it("won't cross a sentence break", () => expect(found("hallway rug she wasn't hurt")).toBeNull());
  it("won't match inside a word", () => expect(found("ripped on the hallway")).toBeNull());
  it("won't accept a quote too short or generic to prove anything", () => {
    expect(found("she")).toBeNull();
    expect(found("on the")).toBeNull();
    expect(isWeak(normalize("3:10").text)).toBe(true);
  });
  it("catches a changed negation", () => expect(found("she was hurt")).toBeNull());
  it("matches typographic apostrophes", () => expect(found("She wasn’t hurt")).toBe("She wasn't hurt"));
});
