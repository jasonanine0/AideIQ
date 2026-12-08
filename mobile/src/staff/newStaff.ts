// Checks the add staff form before it goes to the server, with the same limits the API uses,
// so a supervisor gets the message straight away instead of after a round trip.

export type NewStaff = { display_name: string; email: string };

// Deliberately loose: one @, something either side, a dot in the domain. The server has the final say.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function checkNewStaff(name: string, email: string): NewStaff | { error: string } {
  const display_name = name.trim().replace(/\s+/g, " ");
  const address = email.trim();
  if (display_name.length < 2) return { error: "Enter their full name, as it should appear on reports." };
  if (display_name.length > 100) return { error: "That name is too long." };
  if (!EMAIL.test(address) || address.length > 254) return { error: "That doesn't look like an email address." };
  return { display_name, email: address };
}

// The line on the review list card. Locked accounts are called out there, since someone is
// probably waiting to sign in.
export function staffCount(active: number, locked = 0): string {
  if (active === 0) return "No staff accounts yet.";
  const count = active === 1 ? "1 staff account." : `${active} staff accounts.`;
  return locked > 0 ? `${count} ${locked} locked out.` : count;
}
