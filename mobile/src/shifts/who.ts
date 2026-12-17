import type { ShiftStaff } from "../api/types";

// How a person reads in the "Who" list. Staff from another house carry its name, so a
// supervisor can tell a visiting Pat from their own Pat and sees why they are on the list.
export function whoLabel(s: ShiftStaff): string {
  return s.home_house ? `${s.display_name} (${s.home_house})` : s.display_name;
}

// The line under the times. For a visitor it says the shift opens this house only, since
// their shifts at home are set by that house's supervisor.
export function accessNote(s: ShiftStaff | undefined, houseName: string): string {
  if (!s) return "";
  return s.home_house
    ? ` ${s.display_name} can only use AideIQ at ${houseName} during shifts here. Their shifts at ${s.home_house} are set there.`
    : ` ${s.display_name} can only use AideIQ during their shifts.`;
}
