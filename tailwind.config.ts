import type { Config } from "tailwindcss";
import defaultColors from "tailwindcss/colors";

/**
 * IKRIS design tokens — Midnight Navy (matches the "KOL Engagement Platform" reference).
 *  navy      #0A1628  page background
 *  navy2     #0F1E38  sidebar / top bar
 *  navy3     #162848  inputs, inner panels
 *  card      #16243E  cards
 *  border    #1E3055 / #253A60
 *  blue      #0076C6 primary · #0099E6 accent · #00C2FF glow
 *  gold      #C9A84C · #E2C97E
 *  green     #00C896 · amber #F5A623 · red #E84545 · purple #7C5CBF
 *  text      #F0F4FF · muted #6B82A8
 *
 * The app is dark: every colour scale is "inverted" so that the existing classes keep
 * their meaning — 50–200 are dark tinted surfaces, 700–900 are light, readable text.
 * `brand`/`sage` = blue accent, `glow` = gold, `walnut` = navy chrome, `slate` = neutrals.
 */
const NAVY = "#0a1628";

function hex(c: string): [number, number, number] {
  const h = c.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hex(a);
  const [r2, g2, b2] = hex(b);
  const m = (x: number, y: number) => Math.round(x + (y - x) * t).toString(16).padStart(2, "0");
  return `#${m(r1, r2)}${m(g1, g2)}${m(b1, b2)}`;
}
/** Dark-theme scale from an accent colour and a light text tint. */
function scale(accent: string, light: string, lightest: string) {
  return {
    50: mix(NAVY, accent, 0.12), 100: mix(NAVY, accent, 0.18), 200: mix(NAVY, accent, 0.3),
    300: mix(NAVY, accent, 0.5), 400: accent, 500: accent, 600: mix(accent, NAVY, 0.18),
    700: light, 800: mix(light, lightest, 0.45), 900: lightest, 950: "#ffffff",
  };
}
type Pal = Record<string, string>;
const tw = defaultColors as unknown as Record<string, Pal>;
const fromTw = (name: string, accent?: string) => scale(accent ?? tw[name][500], tw[name][300], tw[name][100]);

const blue = scale("#0099e6", "#3db5f2", "#d2eefd");
const gold = scale("#c9a84c", "#e2c97e", "#f6edd2");
const green = scale("#00c896", "#3ddcb1", "#c9f7ea");
const red = scale("#e84545", "#f07f7f", "#fbd9d9");
const amber = scale("#f5a623", "#f8c063", "#fdecc8");
const purple = scale("#7c5cbf", "#a68ddc", "#e6defa");
const navy = {
  50: "#f0f4ff", 100: "#d4def0", 200: "#a9bad6", 300: "#8aa0c4", 400: "#6b82a8", 500: "#253a60",
  600: "#1e3055", 700: "#0f1e38", 800: "#0a1628", 900: "#081222", 950: "#050c18",
};
const neutral = {
  50: "#13213a", 100: "#1a2b47", 200: "#1e3055", 300: "#253a60", 400: "#4a607e", 500: "#6b82a8",
  600: "#8aa0c4", 700: "#b4c4de", 800: "#d4def0", 900: "#f0f4ff", 950: "#ffffff",
};
const CARD = "#16243e";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: blue,
        sage: blue,
        blue,
        sky: fromTw("sky", "#00c2ff"),
        glow: gold,
        walnut: navy,
        slate: neutral,
        gray: neutral,
        zinc: neutral,
        red,
        rose: fromTw("rose"),
        amber,
        yellow: amber,
        orange: fromTw("orange"),
        emerald: green,
        green,
        teal: fromTw("teal"),
        violet: purple,
        purple,
        indigo: fromTw("indigo"),
        pink: fromTw("pink"),
        ink: { DEFAULT: "#f0f4ff", muted: "#a9bad6", soft: "#6b82a8" },
        line: "#1e3055",
        canvas: "#0a1628",
        cream: "#162848",
        card: CARD,
      },
      // Light surfaces become navy cards; `text-white` stays white.
      backgroundColor: { white: CARD },
      gradientColorStops: { white: CARD },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Arial", "sans-serif"],
        serif: ["'Instrument Serif'", "ui-serif", "Georgia", "serif"],
      },
      borderRadius: {
        card: "12px",
      },
      boxShadow: {
        card: "0 1px 0 rgba(255,255,255,0.02) inset, 0 6px 22px -12px rgba(0,0,0,0.55)",
        lift: "0 10px 34px -10px rgba(0,0,0,0.6), 0 0 0 1px rgba(0,153,230,0.18)",
        glow: "0 0 0 1px rgba(0,153,230,0.35), 0 8px 22px -6px rgba(0,153,230,0.45)",
        "inset-walnut": "inset -1px 0 0 #1e3055",
        pop: "0 8px 40px rgba(0,0,0,0.5)",
      },
      transitionTimingFunction: {
        spring: "cubic-bezier(0.34, 1.56, 0.64, 1)",
        smooth: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
      transitionDuration: { 250: "250ms", 350: "350ms" },
      keyframes: {
        rise: { from: { opacity: "0", translate: "0 6px" }, to: { opacity: "1", translate: "none" } },
        "pop-in": { from: { opacity: "0", transform: "translateY(-4px) scale(0.98)" }, to: { opacity: "1", transform: "none" } },
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        shine: { from: { transform: "translateX(-120%) skewX(-20deg)" }, to: { transform: "translateX(220%) skewX(-20deg)" } },
        float: { "0%,100%": { translate: "0 0" }, "50%": { translate: "0 -8px" } },
        drift: {
          "0%,100%": { transform: "translate3d(0,0,0) scale(1)" },
          "50%": { transform: "translate3d(3%,-2%,0) scale(1.06)" },
        },
        grow: { from: { transform: "scaleX(0)" }, to: { transform: "scaleX(1)" } },
        eq: { "0%,100%": { transform: "scaleY(0.35)" }, "50%": { transform: "scaleY(1)" } },
      },
      animation: {
        rise: "rise 260ms ease both",
        "pop-in": "pop-in 180ms ease both",
        "fade-in": "fade-in 200ms ease-out both",
        float: "float 7s ease-in-out infinite",
        drift: "drift 26s ease-in-out infinite",
        grow: "grow 900ms cubic-bezier(0.22,1,0.36,1) both",
        eq: "eq 900ms ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
