import PDFDocument from "pdfkit";
import { dddCode } from "./dddCodes.js";
import { complianceWarnings, type ReportFields } from "./fields.js";
import { HOUSE_TIME_ZONE } from "../houseTime.js";

export type PdfInput = {
  reportId: string;
  agency: string;
  residence: string;
  client: { initials: string; agencyClientId: string };
  staffName: string;
  supervisorName: string;
  level: string;
  fields: ReportFields;
  submittedAt: Date | null;
  approvedAt: Date;
  generatedAt?: Date;
};

const INK = "#17211F";
const MUTED = "#55635F";
const LINE = "#C9D3D0";
const BRAND = "#0B6E69";
const PAGE = { size: "LETTER" as const, margin: 54 };

const INJURY = { none: "None", minor: "Minor (first aid only)", moderate: "Moderate (treated by a medical professional)", major: "Major (hospital treatment)" };

// The built in PDF fonts only cover Latin-1, so typographic quotes and dashes from phone
// keyboards are swapped for plain ones and anything else unprintable becomes "?".
function clean(text: string): string {
  return text
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");
}

const nj = (d: Date, withTime = true) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: HOUSE_TIME_ZONE,
    month: "short", day: "numeric", year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  }).format(d);

function localWhen(date?: string, time?: string): string | undefined {
  if (!date) return undefined;
  const [y, m, d] = date.split("-").map(Number);
  const day = new Date(Date.UTC(y!, m! - 1, d!, 12)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
  if (!time) return day;
  const [h, min] = time.split(":").map(Number);
  const clock = `${((h! + 11) % 12) + 1}:${String(min).padStart(2, "0")} ${h! < 12 ? "AM" : "PM"}`;
  return `${day}, ${clock}`;
}

const yesNo = (v?: boolean) => (v === undefined ? undefined : v ? "Yes" : "No");

export function renderReportPdf(input: PdfInput): Promise<Buffer> {
  const f = input.fields;
  const doc = new PDFDocument({ ...PAGE, bufferPages: true, info: { Title: "Unusual Incident Report", Author: input.agency, Creator: "AideIQ" } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const left = PAGE.margin;
  const width = doc.page.width - PAGE.margin * 2;
  const bottom = () => doc.page.height - PAGE.margin - 30;
  const ensure = (h: number) => {
    if (doc.y + h > bottom()) doc.addPage();
  };
  const rule = (color = LINE) => {
    doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.75).strokeColor(color).stroke();
  };

  // Header
  doc.font("Helvetica-Bold").fontSize(20).fillColor(INK).text("Unusual Incident Report", left, PAGE.margin, { width: width - 90 });
  doc.font("Helvetica").fontSize(10).fillColor(MUTED).text(clean(`${input.agency}  |  ${input.residence}`), { width: width - 90 });
  const badgeY = PAGE.margin;
  doc.roundedRect(left + width - 78, badgeY, 78, 40, 4).lineWidth(1.5).strokeColor(BRAND).stroke();
  doc.font("Helvetica").fontSize(8).fillColor(BRAND).text("LEVEL", left + width - 78, badgeY + 6, { width: 78, align: "center" });
  doc.font("Helvetica-Bold").fontSize(16).text(clean(input.level), left + width - 78, badgeY + 17, { width: 78, align: "center" });
  doc.y = Math.max(doc.y, badgeY + 40) + 14;
  doc.x = left;
  rule(INK);
  doc.moveDown(0.8);

  // Key facts in two columns
  const discovered = localWhen(f.discovered_date, f.discovered_time);
  // Pairs that belong together sit side by side. A null slot leaves that column empty.
  type Item = [string, string | undefined] | null;
  const facts: Item[] = [
    ["Client", `${input.client.initials}  (ID ${input.client.agencyClientId})`], ["DDD incident code", codeWithLabel(f.ddd_code)],
    ["Incident type", f.incident_type], ["Date and time", localWhen(f.incident_date, f.incident_time)],
    ["Location", f.location], discovered ? ["Discovered", discovered] : null,
    ["Reported by", input.staffName], ["Sent for review", input.submittedAt ? nj(input.submittedAt) : undefined],
    ["Approved by", input.supervisorName], ["Approved", nj(input.approvedAt)],
  ];
  // Short label and value pairs, two to a row.
  const colW = (width - 24) / 2;
  const grid = (items: Item[]) => {
    for (let i = 0; i < items.length; i += 2) {
      ensure(34);
      const rowTop = doc.y;
      let rowBottom = rowTop;
      [items[i], items[i + 1]].forEach((item, col) => {
        if (!item) return;
        const x = left + col * (colW + 24);
        doc.font("Helvetica").fontSize(8.5).fillColor(MUTED).text(item[0], x, rowTop, { width: colW });
        doc.font("Helvetica").fontSize(10.5).fillColor(item[1] ? INK : MUTED).text(clean(item[1] ?? "Not recorded"), x, doc.y + 1, { width: colW });
        rowBottom = Math.max(rowBottom, doc.y);
      });
      doc.y = rowBottom + 6;
    }
    doc.x = left;
  };
  grid(facts);
  doc.moveDown(0.4);

  const section = (title: string) => {
    ensure(60);
    doc.moveDown(0.4);
    doc.font("Helvetica-Bold").fontSize(12).fillColor(INK).text(title, left, doc.y, { width });
    doc.moveDown(0.2);
    rule();
    doc.moveDown(0.4);
  };
  const para = (label: string, value?: string) => {
    ensure(40);
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor(MUTED).text(label, left, doc.y, { width });
    doc.font("Helvetica").fontSize(10.5).fillColor(value ? INK : MUTED).text(clean(value ?? "Not recorded"), left, doc.y + 1, { width, lineGap: 1.5 });
    doc.moveDown(0.5);
  };

  section("What happened");
  para("Account", f.description);
  if (f.antecedent) para("Just before the incident", f.antecedent);
  para("Actions taken by staff", f.actions_taken);

  section("Injury");
  grid([
    ["Anyone injured", yesNo(f.injury_occurred)],
    ["Medical attention", yesNo(f.medical_attention)],
    ...(f.injury_occurred ? ([["Severity", f.injury_level ? INJURY[f.injury_level] : undefined]] as Item[]) : []),
  ]);
  if (f.injury_occurred) {
    doc.moveDown(0.2);
    para("Injury description", f.injury_description);
  }

  section("Notifications");
  grid([
    [
      "Guardian told (Komninos' Law, 2 hours)",
      f.guardian_notified_at
        ? `${f.guardian_notified_by === "in_person" ? "In person" : "By phone"}, ${nj(new Date(f.guardian_notified_at))}`
        : undefined,
    ],
    ["911 called (Danielle's Law)", yesNo(f.called_911)],
    ["Law enforcement contacted", yesNo(f.law_enforcement_notified)],
  ]);
  doc.moveDown(0.2);
  if (f.notifications?.length) para("Others notified", f.notifications.map((n) => `${n.who}, ${nj(new Date(n.at))}`).join("\n"));
  if (f.witnesses?.length) para("Witnesses", f.witnesses.join(", "));

  const warnings = complianceWarnings(f, input.approvedAt);
  if (warnings.includes("guardian_notice_over_2_hours")) {
    ensure(50);
    doc.moveDown(0.3);
    doc.font("Helvetica-Bold").fontSize(10).fillColor("#8A4B00").text("Note: the guardian was notified more than 2 hours after the incident.", left, doc.y, { width });
  }

  // Footer on every page, written after layout so the page count is known.
  const generated = nj(input.generatedAt ?? new Date());
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const y = doc.page.height - PAGE.margin - 14;
    doc.moveTo(left, y - 6).lineTo(left + width, y - 6).lineWidth(0.5).strokeColor(LINE).stroke();
    doc.font("Helvetica").fontSize(7.5).fillColor(MUTED);
    doc.text(`Confidential. Contains protected health information. Report ${input.reportId.slice(0, 8)}. Generated ${generated} by AideIQ.`, left, y, { width: width - 70, lineBreak: false });
    doc.text(`Page ${i - range.start + 1} of ${range.count}`, left + width - 70, y, { width: 70, align: "right", lineBreak: false });
  }

  doc.end();
  return done;
}

// "IN216, Self injury, major", so a reader doesn't need the circular open to follow the code.
function codeWithLabel(code?: string): string | undefined {
  if (!code) return undefined;
  const known = dddCode(code);
  return known ? `${code}, ${known.label}` : code;
}
