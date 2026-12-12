import { render, screen } from "@testing-library/react-native";
import type { ReportSend } from "../src/api/types";
import { answerText, resends } from "../src/review/history";
import { StaffChanges } from "../src/review/StaffChanges";

// lucide ships ES modules only, which jest won't load. Icons don't matter to these tests.
jest.mock("lucide-react-native", () => new Proxy({}, { get: (_, name) => (name === "__esModule" ? false : () => null) }));

const first: ReportSend = {
  number: 1,
  sent_at: "2026-12-11T15:00:00.000Z",
  sent_by: "u1",
  sent_back: null,
  changed: [],
  transcript_changed: false,
};
const resend = (number: number, reason: string, extra: Partial<ReportSend> = {}): ReportSend => ({
  number,
  sent_at: `2026-12-11T1${number + 5}:00:00.000Z`,
  sent_by: "u1",
  sent_back: { at: `2026-12-11T1${number + 4}:00:00.000Z`, by: "s1", reason },
  changed: [],
  transcript_changed: false,
  ...extra,
});

describe("resends", () => {
  it("leaves out the first send and puts the newest first", () => {
    const second = resend(2, "Which hall?");
    const third = resend(3, "Add the nurse's time.");
    expect(resends([first, second, third])).toEqual([third, second]);
  });

  it("is empty for a report that was never sent back", () => expect(resends([first])).toEqual([]));
});

describe("answerText", () => {
  it("says Blank for a missing, empty or cleared answer", () => {
    expect(answerText("location", null)).toBe("Blank");
    expect(answerText("location", "")).toBe("Blank");
    expect(answerText("witnesses", [])).toBe("Blank");
  });

  it("shows typed dates and times as typed, not shifted by the phone's time zone", () => {
    expect(answerText("incident_date", "2026-11-04")).toBe("Nov 4, 2026");
    expect(answerText("incident_time", "00:05")).toBe("12:05 AM");
    expect(answerText("discovered_time", "14:30")).toBe("2:30 PM");
  });

  it("uses the same words as the rest of the review screen", () => {
    expect(answerText("injury_occurred", true)).toBe("Yes");
    expect(answerText("called_911", false)).toBe("No");
    expect(answerText("injury_level", "moderate")).toBe("Moderate: seen by a nurse or doctor");
    expect(answerText("guardian_notified_by", "in_person")).toBe("In person");
    expect(answerText("ddd_code", "IN216")).toMatch(/^IN216, /);
    expect(answerText("witnesses", ["Staff Two", "Nurse"])).toBe("Staff Two, Nurse");
  });

  it("falls back to the stored value rather than hiding something it doesn't recognise", () => {
    expect(answerText("ddd_code", "ZZ999")).toBe("ZZ999");
    expect(answerText("incident_date", "last Tuesday")).toBe("last Tuesday");
  });
});

describe("StaffChanges", () => {
  it("shows each changed answer before and after, with the note staff were answering", async () => {
    await render(
      <StaffChanges
        staff="Demo DSP One"
        sends={[
          first,
          resend(2, "Say where in the living room.", {
            changed: [
              { field: "location", before: "Living room", after: "Living room, by the couch" },
              { field: "antecedent", before: null, after: "Client had just woken from a nap." },
            ],
            transcript_changed: true,
          }),
        ]}
      />,
    );
    expect(screen.getByText("Say where in the living room.")).toBeTruthy();
    expect(screen.getByLabelText("Where did it happen? Before: Living room. After: Living room, by the couch.")).toBeTruthy();
    expect(screen.getByLabelText("What was going on just before? Before: Blank. After: Client had just woken from a nap.")).toBeTruthy();
    expect(screen.getByText(/They also recorded more/)).toBeTruthy();
  });

  it("says so when staff sent it again without changing anything", async () => {
    await render(<StaffChanges staff="Demo DSP One" sends={[first, resend(2, "Check the time.")]} />);
    expect(screen.getByText("Sent again without changing any answers.")).toBeTruthy();
  });

  it("shows nothing for a report that was never sent back, or while loading", async () => {
    await render(<StaffChanges staff="Demo DSP One" sends={[first]} />);
    expect(screen.queryByText("What staff changed")).toBeNull();
    await render(<StaffChanges staff="Demo DSP One" />);
    expect(screen.queryByText("What staff changed")).toBeNull();
  });

  it("says when the changes couldn't be loaded instead of looking like there were none", async () => {
    await render(<StaffChanges staff="Demo DSP One" error="Can't reach AideIQ." />);
    expect(screen.getByText("What staff changed")).toBeTruthy();
    expect(screen.getByText("Can't reach AideIQ.")).toBeTruthy();
  });
});
