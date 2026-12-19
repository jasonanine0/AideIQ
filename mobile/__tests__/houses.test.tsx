import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { Login } from "../src/api/types";
import { asksWhichHouse, noShiftAt, tokenForHouse } from "../src/auth/houses";
import { HousePicker } from "../src/auth/HousePicker";
import { HeaderTitle } from "../src/ui";

// lucide ships ES modules only, which jest won't load. Icons don't matter to these tests.
jest.mock("lucide-react-native", () => new Proxy({}, { get: (_, name) => (name === "__esModule" ? false : () => null) }));

const maple = { id: "h-maple", name: "Maple House" };
const birch = { id: "h-birch", name: "Birch House" };
const oneHouse: Login = { token: "t-maple", residence_id: maple.id, residences: [maple] };
const twoHouses: Login = { token: "t-maple", residence_id: maple.id, residences: [maple, birch] };

describe("asksWhichHouse", () => {
  it("only asks staff set up for more than one house", () => {
    expect(asksWhichHouse(oneHouse)).toBe(false);
    expect(asksWhichHouse(twoHouses)).toBe(true);
  });
});

describe("tokenForHouse", () => {
  it("reuses the first token for the house it was issued for", async () => {
    const signInTo = jest.fn();
    await expect(tokenForHouse(twoHouses, maple, signInTo)).resolves.toBe("t-maple");
    expect(signInTo).not.toHaveBeenCalled();
  });

  it("signs in again naming any other house, so the server checks it", async () => {
    const signInTo = jest.fn(async (id: string) => ({ ...twoHouses, token: "t-birch", residence_id: id }));
    await expect(tokenForHouse(twoHouses, birch, signInTo)).resolves.toBe("t-birch");
    expect(signInTo).toHaveBeenCalledWith(birch.id);
  });

  it("passes on a refusal instead of falling back to the home house", async () => {
    const refused = new Error("not_your_house");
    await expect(tokenForHouse(twoHouses, birch, () => Promise.reject(refused))).rejects.toBe(refused);
  });
});

describe("HousePicker", () => {
  it("lists each house and marks the home house", async () => {
    await render(<HousePicker houses={[maple, birch]} homeId={maple.id} onPick={jest.fn()} onBack={jest.fn()} />);
    expect(screen.getByText("Which house are you at?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Maple House, Home house" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Birch House" })).toBeTruthy();
  });

  it("signs in to the house tapped", async () => {
    const onPick = jest.fn(async () => undefined);
    await render(<HousePicker houses={[maple, birch]} homeId={maple.id} onPick={onPick} onBack={jest.fn()} />);
    await fireEvent.press(screen.getByRole("button", { name: "Birch House" }));
    await waitFor(() => expect(onPick).toHaveBeenCalledWith(birch));
  });

  it("stays open with the reason when that house can't be used, so they can pick again", async () => {
    const onPick = jest.fn(async () => noShiftAt(maple));
    await render(<HousePicker houses={[maple, birch]} homeId={maple.id} onPick={onPick} onBack={jest.fn()} />);
    await fireEvent.press(screen.getByRole("button", { name: "Maple House, Home house" }));
    expect(await screen.findByText("You don't have a shift at Maple House right now. Pick the house you're working at, or ask your supervisor.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Birch House" })).toBeTruthy();
  });

  it("goes back to the password form", async () => {
    const onBack = jest.fn();
    await render(<HousePicker houses={[maple, birch]} homeId={maple.id} onPick={jest.fn()} onBack={onBack} />);
    await fireEvent.press(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalled();
  });
});

describe("HeaderTitle", () => {
  it("names the house under the screen title", async () => {
    await render(<HeaderTitle title="Report" house="Birch House" />);
    expect(screen.getByText("Report")).toBeTruthy();
    expect(screen.getByLabelText("At Birch House")).toBeTruthy();
  });
});
