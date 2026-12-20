import type { PilotNumbers } from "../src/api/types";
import { minutesLabel, pilotBasis, pilotSummary, sentBackCount, shareLabel } from "../src/review/pilot";

const numbers = (over: Partial<PilotNumbers> = {}): PilotNumbers => ({
  days: 30,
  since: "2026-11-20T17:00:00.000Z",
  until: "2026-12-20T17:00:00.000Z",
  sent: 12,
  average_minutes_to_send: 18,
  median_minutes_to_send: 14,
  sent_back: 2,
  sent_back_share: 2 / 12,
  ...over,
});

describe("minutesLabel", () => {
  it.each([
    [null, "None sent"],
    [0, "Under 1 min"],
    [1, "1 min"],
    [59, "59 min"],
    [60, "1 hr"],
    [65, "1 hr 5 min"],
    [23 * 60 + 59, "23 hr 59 min"],
    [24 * 60, "1 day"],
    [27 * 60 + 20, "1 day 3 hr"],
    // 2 days 23 hr 40 min rounds up to 3 days, not "2 days 24 hr".
    [3 * 24 * 60 - 20, "3 days"],
  ])("says %j minutes as %j", (minutes, label) => expect(minutesLabel(minutes)).toBe(label));
});

describe("shareLabel", () => {
  it("gives a whole percent", () => {
    expect(shareLabel(2 / 12)).toBe("17%");
    expect(shareLabel(0)).toBe("0%");
    expect(shareLabel(1)).toBe("100%");
  });

  it("never rounds a few send backs down to 0%", () => expect(shareLabel(1 / 300)).toBe("Under 1%"));

  it("has nothing to share when nothing was sent", () => expect(shareLabel(null)).toBe("None sent"));
});

describe("pilotSummary", () => {
  it("puts both numbers in one line", () =>
    expect(pilotSummary(numbers())).toBe("12 reports sent in the last 30 days, 18 min from start to send on average. 2 were sent back (17%)."));

  it("counts one of each properly", () =>
    expect(pilotSummary(numbers({ sent: 1, sent_back: 1, sent_back_share: 1, average_minutes_to_send: 75 }))).toBe(
      "1 report sent in the last 30 days, 1 hr 15 min from start to send on average. 1 was sent back (100%).",
    ));

  it("keeps a quick average in lower case mid sentence", () =>
    expect(pilotSummary(numbers({ sent: 2, sent_back: 0, sent_back_share: 0, average_minutes_to_send: 0 }))).toBe(
      "2 reports sent in the last 30 days, under 1 min from start to send on average. 0 were sent back (0%).",
    ));

  it("says so when nothing was sent", () =>
    expect(pilotSummary(numbers({ days: 90, sent: 0, sent_back: 0, sent_back_share: null, average_minutes_to_send: null }))).toBe(
      "No reports sent in the last 90 days.",
    ));
});

describe("sentBackCount", () => {
  it("puts the send backs over the reports sent", () => expect(sentBackCount(numbers())).toBe("2 of 12"));
});

describe("pilotBasis", () => {
  it("names the dates the numbers cover", () => expect(pilotBasis(numbers())).toBe("From 12 reports first sent between Nov 20 and Dec 20."));
});
