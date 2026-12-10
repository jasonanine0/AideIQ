import type { Level } from "../api/types";

// The Circular #14 community incident codes, for the supervisor's picker. A copy of
// api/src/reports/dddCodes.ts, where the sources are cited; an API test fails if they differ.
// Labels are our own plain English, not the circular's wording.

export type DddCode = { code: string; level: Level; heading: string; label: string };

export const DDD_CODES: readonly DddCode[] = [
  { code: "AB116", level: "A+", heading: "Abuse", label: "Alleged physical abuse of a person, major injury" },
  { code: "AB114", level: "A", heading: "Abuse", label: "Alleged physical abuse of a person, moderate injury" },
  { code: "AB112", level: "B", heading: "Abuse", label: "Alleged physical abuse of a person, minor injury" },
  { code: "AB110", level: "B", heading: "Abuse", label: "Alleged physical abuse of a person, no injury" },
  { code: "AB220", level: "A+", heading: "Abuse", label: "Emotional abuse, substantiated (DYFS/IA cases only)" },
  { code: "AB210", level: "A", heading: "Abuse", label: "Emotional abuse, risk of harm (DYFS/IA cases only)" },
  { code: "AB310", level: "B", heading: "Abuse", label: "Alleged verbal or psychological abuse, no physical act" },
  { code: "AB420", level: "A+", heading: "Abuse", label: "Alleged sexual abuse with penetration, genital or oral contact" },
  { code: "AB410", level: "A", heading: "Abuse", label: "Alleged sexual abuse, other sexual contact" },

  { code: "AS116", level: "A", heading: "Assault", label: "One person assaults another person served, major injury" },
  { code: "AS114", level: "B", heading: "Assault", label: "One person assaults another person served, moderate injury" },
  { code: "AS126", level: "A", heading: "Assault", label: "Person assaults staff, major injury" },
  { code: "AS124", level: "B", heading: "Assault", label: "Person assaults staff, moderate injury" },
  { code: "AS136", level: "A", heading: "Assault", label: "Person assaults someone else (not staff), major injury" },
  { code: "AS134", level: "B", heading: "Assault", label: "Person assaults someone else (not staff), moderate injury" },
  { code: "AS316", level: "A", heading: "Assault", label: "Someone from outside assaults the person, major injury" },
  { code: "AS314", level: "B", heading: "Assault", label: "Someone from outside assaults the person, moderate injury" },

  { code: "CR400", level: "A", heading: "Criminal activity", label: "Suspected crime likely to draw the press" },

  { code: "DL010", level: "A", heading: "Danielle's Law", label: "Life threatening medical emergency, 911 called" },
  { code: "DL011", level: "A", heading: "Danielle's Law", label: "Life threatening medical emergency, 911 not called" },
  { code: "DL020", level: "A", heading: "Danielle's Law", label: "Life threatening emergency, not medical, 911 called" },
  { code: "DL021", level: "A", heading: "Danielle's Law", label: "Life threatening emergency, not medical, 911 not called" },

  { code: "DT110", level: "A", heading: "Death", label: "Expected death from a known illness or condition" },
  { code: "DT210", level: "A+", heading: "Death", label: "Sudden unexpected death, for example choking or heart attack" },
  { code: "DT310", level: "A+", heading: "Death", label: "Unexpected death, suicide" },
  { code: "DT320", level: "A+", heading: "Death", label: "Unexpected death, accident" },
  { code: "DT410", level: "A+", heading: "Death", label: "Unexpected death, cause not yet known (follow up)" },

  { code: "EL110", level: "A+", heading: "Elopement", label: "Left without permission while under court or legal custody" },
  { code: "EL120", level: "A", heading: "Elopement", label: "Gone from a screening center, not back within 2 hours" },

  { code: "EX110", level: "A", heading: "Exploitation", label: "Staff used the person for their own gain (not money)" },
  { code: "EX130", level: "A", heading: "Exploitation", label: "Staff misused the person's money, $500 or more" },
  { code: "EX140", level: "B", heading: "Exploitation", label: "Staff misused the person's money, under $500 or unknown" },

  { code: "IN116", level: "A", heading: "Injury", label: "Accidental injury, major" },
  { code: "IN114", level: "B", heading: "Injury", label: "Accidental injury, moderate" },
  { code: "IN216", level: "A", heading: "Injury", label: "Self injury, major" },
  { code: "IN214", level: "B", heading: "Injury", label: "Self injury, moderate" },
  { code: "IN226", level: "A", heading: "Injury", label: "Ate something not food (known PICA), major injury" },
  { code: "IN224", level: "B", heading: "Injury", label: "Ate something not food (known PICA), moderate injury" },
  { code: "IN316", level: "A", heading: "Injury", label: "Injury of unknown cause, major" },
  { code: "IN314", level: "B", heading: "Injury", label: "Injury of unknown cause, moderate" },
  { code: "IN426", level: "A", heading: "Injury", label: "Staff hurt at work (not an assault), major" },
  { code: "IN436", level: "A", heading: "Injury", label: "Staff hurt on site, not working (not an assault), major" },
  { code: "IN516", level: "A", heading: "Injury", label: "Injury from a restraint, major" },
  { code: "IN514", level: "B", heading: "Injury", label: "Injury from a restraint, moderate" },
  { code: "IN510", level: "B", heading: "Injury", label: "Injury from a restraint, minor" },

  { code: "MD110", level: "B", heading: "Medical", label: "One case of a reportable disease" },
  { code: "MD120", level: "A", heading: "Medical", label: "Outbreak of a communicable disease affecting the program" },
  { code: "MD220", level: "A", heading: "Medical", label: "Medication or treatment error that needed medical care" },
  { code: "MD212", level: "B", heading: "Medical", label: "Medication or treatment error that could have caused harm" },

  { code: "NE216", level: "A", heading: "Neglect", label: "Neglect, major injury" },
  { code: "NE214", level: "B", heading: "Neglect", label: "Neglect, moderate injury" },
  { code: "NE212", level: "B", heading: "Neglect", label: "Neglect, minor injury" },
  { code: "NE213", level: "B", heading: "Neglect", label: "Neglect, no injury but the person was put at risk" },

  { code: "OP310", level: "A", heading: "Operational", label: "Spill or illegal dumping" },
  { code: "OP430", level: "A+", heading: "Operational", label: "Major fire: building unusable or anyone hurt" },
  { code: "OP420", level: "A", heading: "Operational", label: "Fire that needed outside help to put out" },
  { code: "OP410", level: "B", heading: "Operational", label: "Minor fire put out by staff" },
  { code: "OP590", level: "A+", heading: "Operational", label: "Press interest, when no other code fits" },
  { code: "OP540", level: "A", heading: "Operational", label: "Unexpected staff shortage affecting safety" },
  { code: "OP530", level: "A+", heading: "Operational", label: "Threat to public safety needing an immediate response" },
  { code: "OP520", level: "A+", heading: "Operational", label: "Disturbance involving five or more people" },
  { code: "OP510", level: "A", heading: "Operational", label: "Utility or equipment failure that creates a safety risk" },
  { code: "OP500", level: "B", heading: "Operational", label: "Unannounced inspection or investigation visit" },
  { code: "OP740", level: "A", heading: "Operational", label: "Theft of the person's money or property over $200" },
  { code: "OP745", level: "B", heading: "Operational", label: "Loss of the person's money or property over $200" },

  { code: "RE111", level: "B", heading: "Restraint use", label: "Restraint without an order or plan, or against the plan" },
  { code: "RE120", level: "B", heading: "Restraint use", label: "Restraint used to pull the person out of danger" },

  { code: "RG210", level: "A", heading: "Rights violation", label: "Rights violation challenged by a legal or advocacy group" },
  { code: "RG110", level: "B", heading: "Rights violation", label: "Rights violation, not challenged" },

  { code: "SA200", level: "A+", heading: "Sexual assault", label: "Sexual assault, the person as victim or perpetrator" },

  { code: "SX110", level: "B", heading: "Sexual contact", label: "Unwanted sexual contact between two people served" },
  { code: "SX120", level: "B", heading: "Sexual contact", label: "Unwanted sexual contact by the person toward staff or others" },
  { code: "SX310", level: "A", heading: "Sexual contact", label: "Unwanted sexual contact toward the person by someone else" },
  { code: "SX400", level: "B", heading: "Sexual contact", label: "Exposure or masturbation in public, no contact" },

  { code: "SU116", level: "A+", heading: "Suicide attempt", label: "Suicide attempt, major injury" },
  { code: "SU114", level: "B", heading: "Suicide attempt", label: "Suicide attempt, moderate injury" },
  { code: "SU113", level: "B", heading: "Suicide attempt", label: "Suicide attempt, minor injury" },

  { code: "WK410", level: "A+", heading: "Walkaway", label: "Missing, and a danger to self or others" },
  { code: "WK320", level: "A", heading: "Walkaway", label: "Missing, at risk from disability or extreme weather" },
  { code: "WK310", level: "A", heading: "Walkaway", label: "Missing, at risk because 18 or under, or 60 and over" },

  { code: "EE110", level: "B", heading: "Error", label: "Report entered by mistake" },
];

// Which code headings fit each incident type staff can pick (INCIDENT_TYPES in
// report/questions.ts). Injuries can come from an assault, and a medical call can fall under
// Danielle's Law, so some types offer more than one heading. The supervisor can always show
// every code, because staff may have picked the type loosely.
const HEADINGS_FOR_TYPE: Record<string, string[]> = {
  Injury: ["Injury", "Assault"],
  Medical: ["Medical", "Danielle's Law"],
  Elopement: ["Elopement"],
  "Walk away": ["Walkaway"],
  "Restraint use": ["Restraint use", "Injury"],
  "Rights violation": ["Rights violation"],
  "Danielle's Law (911 call)": ["Danielle's Law"],
  "Abuse (alleged)": ["Abuse"],
  "Neglect (alleged)": ["Neglect"],
  "Exploitation (alleged)": ["Exploitation", "Operational"],
  "Sexual contact": ["Sexual contact"],
  "Sexual conduct": ["Sexual contact"],
  "Sexual assault (alleged)": ["Sexual assault", "Abuse"],
  "Suicide attempt": ["Suicide attempt"],
  Death: ["Death"],
  Operational: ["Operational", "Criminal activity"],
};

// Restraint injuries are the only Injury codes that fit "Restraint use", and theft or loss of
// money the only Operational ones that fit "Exploitation", so those types get just those codes.
const ONLY: Record<string, (c: DddCode) => boolean> = {
  "Restraint use": (c) => c.heading !== "Injury" || c.code.startsWith("IN5"),
  "Exploitation (alleged)": (c) => c.heading !== "Operational" || c.code === "OP740" || c.code === "OP745",
};

// The codes to offer first for what staff picked. An unknown or missing type gets every code.
export function codesFor(incidentType: string | undefined): readonly DddCode[] {
  const headings = incidentType ? HEADINGS_FOR_TYPE[incidentType] : undefined;
  if (!headings) return DDD_CODES;
  const keep = ONLY[incidentType!] ?? (() => true);
  return DDD_CODES.filter((c) => headings.includes(c.heading) && keep(c));
}

// Codes grouped under their heading, keeping the circular's order.
export function byHeading(codes: readonly DddCode[]): { heading: string; codes: DddCode[] }[] {
  const groups: { heading: string; codes: DddCode[] }[] = [];
  for (const c of codes) {
    const last = groups[groups.length - 1];
    if (last?.heading === c.heading) last.codes.push(c);
    else groups.push({ heading: c.heading, codes: [c] });
  }
  return groups;
}

export const findCode = (code: string | undefined): DddCode | undefined => DDD_CODES.find((c) => c.code === code);

// Circular #14 sets a level for every code. The supervisor still decides, but a level lower
// than the code's means a call to DDD that should have been made right away might not be.
export function levelMismatch(code: string | undefined, picked: Level | undefined): string | null {
  const found = findCode(code);
  if (!found || !picked || found.level === picked) return null;
  const rank: Record<Level, number> = { "A+": 2, A: 1, B: 0 };
  return rank[picked] < rank[found.level]
    ? `Circular #14 lists ${found.code} as level ${found.level}, higher than the ${picked} you picked. Check before approving.`
    : `Circular #14 lists ${found.code} as level ${found.level}. You picked ${picked}, which is higher.`;
}
