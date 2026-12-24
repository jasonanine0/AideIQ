import { fireEvent, render, screen } from "@testing-library/react-native";
import type { AuditEvent } from "../src/api/types";
import { formatWhen } from "../src/report/questions";
import { actionText, people, trailRows, whenText } from "../src/review/audit";
import { WhoOpened } from "../src/review/WhoOpened";

// lucide ships ES modules only, which jest won't load. Icons don't matter to these tests.
jest.mock("lucide-react-native", () => new Proxy({}, { get: (_, name) => (name === "__esModule" ? false : () => null) }));

const staff = { id: "u1", name: "Demo DSP One", role: "staff" as const };
const sup = { id: "s1", name: "Demo Supervisor", role: "supervisor" as const };
const other = { id: "s2", name: "Night Supervisor", role: "supervisor" as const };

let minute = 0;
const at = () => `2026-12-24T15:${String(minute++).padStart(2, "0")}:00.000Z`;
const ev = (by: AuditEvent["by"], action: string): AuditEvent => ({ at: at(), action, by });

beforeEach(() => {
  minute = 0;
});

describe("actionText", () => {
  it("says each report action in plain words", () => {
    expect(actionText("report.view")).toBe("opened it");
    expect(actionText("report.submit")).toBe("sent it for review");
    expect(actionText("report.export")).toBe("downloaded the PDF");
    expect(actionText("report.audit")).toBe("looked at who opened it");
  });

  it("shows an action it doesn't know by its name rather than hiding it", () => {
    expect(actionText("report.something_new")).toBe("report.something_new");
  });
});

describe("trailRows", () => {
  it("puts the newest first and calls the person looking You", () => {
    const events = [ev(staff, "report.create"), ev(staff, "report.submit"), ev(sup, "report.view")];
    const rows = trailRows(events, "s1");
    expect(rows.map((r) => [r.who, r.did])).toEqual([
      ["You", "opened it"],
      ["Demo DSP One", "sent it for review"],
      ["Demo DSP One", "started the report"],
    ]);
    expect(rows[0].last).toBe(events[2].at);
  });

  it("folds the same person doing the same thing in a row into one line, keeping the last time", () => {
    const events = [ev(sup, "report.view"), ev(sup, "report.view"), ev(sup, "report.view")];
    const [row] = trailRows(events);
    expect(trailRows(events)).toHaveLength(1);
    expect(row.times).toBe(3);
    expect(row.last).toBe(events[2].at);
    expect(whenText(row)).toBe(`3 times, last ${formatWhen(events[2].at)}`);
  });

  it("never folds across something else that happened in between, so the order stays true", () => {
    const events = [ev(sup, "report.view"), ev(other, "report.view"), ev(sup, "report.view"), ev(sup, "report.edit"), ev(sup, "report.view")];
    expect(trailRows(events).map((r) => `${r.who} ${r.did} ${r.times}`)).toEqual([
      "Demo Supervisor opened it 1",
      "Demo Supervisor changed answers 1",
      "Demo Supervisor opened it 1",
      "Night Supervisor opened it 1",
      "Demo Supervisor opened it 1",
    ]);
  });

  it("counts each person once", () => {
    expect(people([ev(staff, "report.create"), ev(sup, "report.view"), ev(sup, "report.audit"), ev(staff, "report.edit")])).toBe(2);
  });
});

describe("WhoOpened", () => {
  it("lists each person and what they did, each one item for screen readers", async () => {
    const events = [ev(staff, "report.create"), ev(staff, "report.submit"), ev(other, "report.view"), ev(sup, "report.view"), ev(sup, "report.audit")];
    await render(<WhoOpened events={events} meId="s1" />);
    expect(screen.getByText("Who opened this")).toBeTruthy();
    expect(screen.getByText(/^3 people have been in this report/)).toBeTruthy();
    expect(screen.getByLabelText(`Night Supervisor, supervisor, opened it. ${formatWhen(events[2].at)}.`)).toBeTruthy();
    expect(screen.getByLabelText(`Demo DSP One, staff, sent it for review. ${formatWhen(events[1].at)}.`)).toBeTruthy();
    expect(screen.getByLabelText(`You, supervisor, looked at who opened it. ${formatWhen(events[4].at)}.`)).toBeTruthy();
  });

  it("shows the newest eight and the rest on a tap", async () => {
    // Alternate two people so nothing folds: twelve rows.
    const events = Array.from({ length: 12 }, (_, i) => ev(i % 2 ? sup : other, "report.view"));
    await render(<WhoOpened events={events} />);
    expect(screen.getAllByLabelText(/opened it\./)).toHaveLength(8);
    await fireEvent.press(screen.getByText("Show all 12"));
    expect(screen.getAllByLabelText(/opened it\./)).toHaveLength(12);
    await fireEvent.press(screen.getByText("Show fewer"));
    expect(screen.getAllByLabelText(/opened it\./)).toHaveLength(8);
  });

  it("shows nothing while loading", async () => {
    await render(<WhoOpened />);
    expect(screen.queryByText("Who opened this")).toBeNull();
  });

  it("says when the list couldn't be loaded instead of looking like nobody opened it", async () => {
    await render(<WhoOpened error="Can't reach AideIQ." />);
    expect(screen.getByText("Who opened this")).toBeTruthy();
    expect(screen.getByText("Can't reach AideIQ.")).toBeTruthy();
  });
});
