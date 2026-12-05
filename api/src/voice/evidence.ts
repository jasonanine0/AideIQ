// Checks that a quote the language model gave as evidence really appears in the transcript.
// No second AI call: plain text matching, so the check itself can't hallucinate.
//
// The approach follows the evidence linking in arthamegayasa/medical-ai-scribe (MIT): fold case,
// accents and punctuation, keep numbers whole, refuse to match across a sentence break, refuse
// quotes too short or generic to prove anything. Only exact word aligned matches count here,
// because a near match can hide a flipped negation ("was hurt" against "wasn't hurt").

const WORD = /[\p{L}\p{N}]/u;
const DIGIT = /\p{N}/u;
const SENTENCE_END = /[.!?;…]/u;
const NUMBER_JOINERS = new Set([".", ",", "/", ":", "-"]);
const BREAK = "|";

// Words that prove nothing on their own.
const FILLER = new Set(
  `a an the and or but of to in on at for with by from as if so it its is are was were be been am i you he she we they me my
   your his her our their this that these those there here yes yeah no not ok okay right well um uh hmm oh just also very
   really do does did have has had can could will would then than out up like um she's he's it's i'm`.split(/\s+/),
);

export type Located = { start: number; end: number };

type Normalized = { text: string; starts: number[]; ends: number[] };

function fold(ch: string): string {
  return ch.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

// Lowercases, strips accents, turns every run of punctuation and spaces into one space, and a run
// holding sentence punctuation into " | ", remembering where each character came from.
export function normalize(input: string): Normalized {
  const chars: { ch: string; folded: string; start: number; end: number }[] = [];
  let at = 0;
  for (const ch of input) {
    chars.push({ ch, folded: fold(ch), start: at, end: at + ch.length });
    at += ch.length;
  }
  let text = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let prev = "";
  const push = (piece: string, from: { start: number; end: number }) => {
    text += piece;
    prev = piece;
    starts.push(from.start);
    ends.push(from.end);
  };
  let gap: (typeof chars)[number] | null = null;
  let stop: (typeof chars)[number] | null = null;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    for (const piece of c.folded) {
      if (WORD.test(piece)) {
        if (text && gap) {
          if (stop) {
            push(" ", stop);
            push(BREAK, stop);
            push(" ", stop);
          } else push(" ", gap);
        } else if (DIGIT.test(prev) && !DIGIT.test(piece)) push(" ", c);
        gap = null;
        stop = null;
        push(piece, c);
        continue;
      }
      const next = chars[i + 1]?.folded[0] ?? "";
      if (NUMBER_JOINERS.has(piece) && !gap && DIGIT.test(prev) && DIGIT.test(next)) {
        push(piece, c);
        continue;
      }
      if (!gap) gap = c;
      if (!stop && SENTENCE_END.test(c.ch)) stop = c;
    }
  }
  return { text, starts, ends };
}

export function isWeak(normalizedQuote: string): boolean {
  const words = normalizedQuote.split(" ").filter((w) => w && w !== BREAK);
  if (words.join("").length < 3) return true;
  if (words.length === 1 && /^[\p{N}.,/:-]+$/u.test(words[0]!)) return true;
  return words.every((w) => FILLER.has(w));
}

export class TranscriptIndex {
  private readonly n: Normalized;
  constructor(readonly transcript: string) {
    this.n = normalize(transcript);
  }

  // Where the quote sits in the original transcript, or null if it isn't there word for word.
  find(quote: string): Located | null {
    const needle = normalize(quote).text;
    if (isWeak(needle)) return null;
    const hay = this.n.text;
    for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + 1)) {
      const before = at === 0 || hay[at - 1] === " ";
      const after = at + needle.length === hay.length || hay[at + needle.length] === " ";
      if (before && after) return { start: this.n.starts[at]!, end: this.n.ends[at + needle.length - 1]! };
    }
    return null;
  }
}
