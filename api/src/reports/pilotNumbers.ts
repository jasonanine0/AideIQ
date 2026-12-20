import type { Db } from "../db/pool.js";

// The two numbers the pilot is judged on, for one house: how long staff take from starting
// a report to sending it, and how often the supervisor has to send one back.
export type PilotNumbers = {
  days: number;
  since: Date;
  until: Date;
  // Reports first sent in the window. Each report counts once, however often it was sent.
  sent: number;
  // From the moment the report was started to its first send, so the time a returned report
  // spent with staff the second time round doesn't hide how quick the first go was.
  average_minutes_to_send: number | null;
  // One draft left open overnight drags the average a long way, so the middle value too.
  median_minutes_to_send: number | null;
  // Of those, how many the supervisor sent back at least once, and that as a share of sent.
  sent_back: number;
  sent_back_share: number | null;
};

// Works from plain columns only (status, times and the kind of each saved copy), so nothing
// is decrypted and the answer never says which report or client it is about.
//
// The first send comes from report_versions. Reports sent before that table existed have
// only submitted_at, their latest send, which is used instead; for those a send back counts
// only while the report is still waiting on staff.
export async function pilotNumbers(db: Db, residenceId: string, days: number, now: Date): Promise<PilotNumbers> {
  const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const { rows } = await db.query<{
    sent: number; average: number | null; median: number | null; sent_back: number;
  }>(
    `WITH sent AS (
       SELECT r.created_at,
              COALESCE(v.first_sent, r.submitted_at) AS first_sent,
              (COALESCE(v.sent_back, false) OR r.status = 'returned') AS sent_back
         FROM reports r
         LEFT JOIN LATERAL (
           SELECT min(at) FILTER (WHERE kind = 'sent') AS first_sent, bool_or(kind = 'returned') AS sent_back
             FROM report_versions WHERE report_id = r.id
         ) v ON true
        WHERE r.residence_id = $1 AND r.status <> 'draft'
     )
     SELECT count(*)::int AS sent,
            round(avg(extract(epoch FROM first_sent - created_at)) / 60)::int AS average,
            round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_sent - created_at)) / 60)::numeric)::int AS median,
            (count(*) FILTER (WHERE sent_back))::int AS sent_back
       FROM sent
      WHERE first_sent > $2 AND first_sent <= $3`,
    [residenceId, since, now],
  );
  const row = rows[0]!;
  return {
    days,
    since,
    until: now,
    sent: row.sent,
    average_minutes_to_send: row.average,
    median_minutes_to_send: row.median,
    sent_back: row.sent_back,
    sent_back_share: row.sent === 0 ? null : row.sent_back / row.sent,
  };
}
