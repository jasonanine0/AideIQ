import type { PilotNumbers } from "../api/types";
import { HOUSE_TIME_ZONE } from "../houseTime";

// The pilot numbers in plain words, for the card on the review list and its screen.

export const PILOT_PERIODS = [30, 90] as const;

const reports = (n: number) => (n === 1 ? "1 report" : `${n} reports`);

// Minutes from starting a report to sending it, as a supervisor would say it out loud.
// Days round to hours and hours to minutes, since nobody needs "1 day 3 hr 12 min".
export function minutesLabel(minutes: number | null): string {
  if (minutes === null) return "None sent";
  if (minutes < 1) return "Under 1 min";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
  }
  const totalHours = Math.round(minutes / 60);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const dayWord = days === 1 ? "1 day" : `${days} days`;
  return hours ? `${dayWord} ${hours} hr` : dayWord;
}

// A share of sent reports as a whole percent. A small share never rounds down to a reassuring 0%.
export function shareLabel(share: number | null): string {
  if (share === null) return "None sent";
  if (share > 0 && share < 0.01) return "Under 1%";
  return `${Math.round(share * 100)}%`;
}

// How many of the reports sent were sent back, for the screen: "1 of 2".
export function sentBackCount(n: PilotNumbers): string {
  return `${n.sent_back} of ${n.sent}`;
}

// The one line on the review list card.
export function pilotSummary(n: PilotNumbers): string {
  if (n.sent === 0) return `No reports sent in the last ${n.days} days.`;
  const back = n.sent_back === 1 ? "1 was" : `${n.sent_back} were`;
  const time = minutesLabel(n.average_minutes_to_send);
  const midSentence = time.charAt(0).toLowerCase() + time.slice(1);
  return `${reports(n.sent)} sent in the last ${n.days} days, ${midSentence} from start to send on average. ${back} sent back (${shareLabel(n.sent_back_share)}).`;
}

// What the numbers on the screen are drawn from, with the dates so a printout makes sense later.
export function pilotBasis(n: PilotNumbers): string {
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: HOUSE_TIME_ZONE });
  return `From ${reports(n.sent)} first sent between ${day(n.since)} and ${day(n.until)}.`;
}
