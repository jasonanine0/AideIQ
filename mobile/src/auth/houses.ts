import type { HouseChoice, Login } from "../api/types";

// Only staff who cover more than one house are asked which one they're at. Everyone else
// goes straight in with the token the password gave them.
export function asksWhichHouse(login: Login): boolean {
  return login.residences.length > 1;
}

// The first sign in already gave a token for the home house. Picking that one reuses it;
// any other house needs a sign in that names it, so the server checks the person may work there.
export async function tokenForHouse(login: Login, house: HouseChoice, signInTo: (residenceId: string) => Promise<Login>): Promise<string> {
  if (house.id === login.residence_id) return login.token;
  return (await signInTo(house.id)).token;
}

// Shown on the picker when the house picked has no shift for them now, so they can pick again.
export function noShiftAt(house: HouseChoice): string {
  return `You don't have a shift at ${house.name} right now. Pick the house you're working at, or ask your supervisor.`;
}
