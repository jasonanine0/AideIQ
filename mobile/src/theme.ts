// One brand colour, neutral greys, and red reserved for things that need action.
export const color = {
  brand: "#0B6E69",
  brandPressed: "#085753",
  brandTint: "#E7F2F1",
  ink: "#17211F",
  inkMuted: "#55635F",
  inkFaint: "#86938F",
  line: "#D5DDDA",
  surface: "#FFFFFF",
  canvas: "#F4F6F5",
  danger: "#B42318",
  dangerTint: "#FDF0EF",
  warning: "#8A4B00",
  warningTint: "#FFF6E5",
  focus: "#0B6E69",
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { sm: 6, md: 8 } as const;

// Sized to be readable at arm's length on a night shift.
export const type = {
  title: { fontSize: 24, lineHeight: 30, fontWeight: "700" as const, color: color.ink },
  heading: { fontSize: 17, lineHeight: 22, fontWeight: "600" as const, color: color.ink },
  body: { fontSize: 16, lineHeight: 22, color: color.ink },
  label: { fontSize: 15, lineHeight: 20, fontWeight: "600" as const, color: color.ink },
  hint: { fontSize: 14, lineHeight: 19, color: color.inkMuted },
  small: { fontSize: 13, lineHeight: 17, color: color.inkMuted },
};

// Minimum height for anything tappable.
export const touch = 52;
