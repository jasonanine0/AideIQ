// Design tokens. The reasons behind them are in docs/DESIGN.md. Three rules matter most:
// pine marks the brand and the main action, the highlighter marks words someone really said
// and nothing else, and amber and red are kept for things that need action. Touch targets are
// large because staff use this tired, at night, often one handed.

export const color = {
  brand: "#14463C",
  brandPressed: "#0E352D",
  brandTint: "#E6EFEA",
  brandEdge: "#BCD1C7",
  // The dark panel behind anything to do with speaking.
  night: "#0F2F28",
  nightLine: "#2C5148",
  onNight: "#FFFFFF",
  onNightMuted: "#B9CFC6",
  // Words from a recording, like a highlighter on paper.
  highlight: "#D9F28B",
  ink: "#14201C",
  inkMuted: "#4E5C57",
  inkFaint: "#8A9691",
  line: "#DFE5E2",
  lineStrong: "#C5CFCA",
  surface: "#FFFFFF",
  canvas: "#F3F6F4",
  muted: "#EBF0ED",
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
  focus: "#14463C",
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { sm: 8, md: 10, lg: 14, xl: 22, pill: 999 } as const;

// Loaded in App.tsx. Each weight is its own font family on native. Schibsted Grotesk is for
// titles and figures, Inter for everything people read or type.
export const font = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
  display: "SchibstedGrotesk_700Bold",
} as const;

export const type = {
  title: { fontFamily: font.display, fontSize: 30, lineHeight: 35, letterSpacing: -0.6, color: color.ink },
  heading: { fontFamily: font.semibold, fontSize: 17, lineHeight: 24, letterSpacing: -0.2, color: color.ink },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 24, color: color.ink },
  label: { fontFamily: font.medium, fontSize: 15, lineHeight: 20, color: color.ink },
  hint: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: color.inkMuted },
  small: { fontFamily: font.medium, fontSize: 13, lineHeight: 18, color: color.inkMuted },
};

// Minimum height for anything tappable.
export const touch = 48;

// A soft card shadow.
export const shadow = {
  shadowColor: "#000",
  shadowOpacity: 0.05,
  shadowRadius: 3,
  shadowOffset: { width: 0, height: 1 },
  elevation: 1,
} as const;
