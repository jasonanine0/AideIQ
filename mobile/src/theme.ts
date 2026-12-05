// Design tokens. Neutrals, borders, radii and type scale follow shadcn/ui (as ported to React
// Native by react-native-reusables); AideIQ's teal is the one brand colour, and red is kept for
// things that need action. Touch targets stay larger than shadcn's defaults because staff use
// this tired, at night, often one handed.

export const color = {
  brand: "#0B6E69",
  brandPressed: "#095A56",
  brandTint: "#E8F3F2",
  brandEdge: "#B7D8D5",
  ink: "#0A0A0A",
  inkMuted: "#525252",
  inkFaint: "#A3A3A3",
  line: "#E5E5E5",
  lineStrong: "#D4D4D4",
  surface: "#FFFFFF",
  canvas: "#FAFAFA",
  muted: "#F5F5F5",
  danger: "#DC2626",
  dangerInk: "#B91C1C",
  dangerTint: "#FEF2F2",
  dangerEdge: "#FECACA",
  warning: "#B45309",
  warningTint: "#FFFBEB",
  warningEdge: "#FDE68A",
  success: "#15803D",
  successTint: "#F0FDF4",
  successEdge: "#BBF7D0",
  focus: "#0B6E69",
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { sm: 8, md: 10, lg: 14, pill: 999 } as const;

// Inter, loaded in App.tsx. Each weight is its own font family on native.
export const font = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
} as const;

export const type = {
  title: { fontFamily: font.bold, fontSize: 26, lineHeight: 32, letterSpacing: -0.4, color: color.ink },
  heading: { fontFamily: font.semibold, fontSize: 17, lineHeight: 24, letterSpacing: -0.2, color: color.ink },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 24, color: color.ink },
  label: { fontFamily: font.medium, fontSize: 15, lineHeight: 20, color: color.ink },
  hint: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: color.inkMuted },
  small: { fontFamily: font.medium, fontSize: 13, lineHeight: 18, color: color.inkMuted },
};

// Minimum height for anything tappable.
export const touch = 48;

// A soft card shadow, the shadcn "shadow-sm".
export const shadow = {
  shadowColor: "#000",
  shadowOpacity: 0.05,
  shadowRadius: 3,
  shadowOffset: { width: 0, height: 1 },
  elevation: 1,
} as const;
