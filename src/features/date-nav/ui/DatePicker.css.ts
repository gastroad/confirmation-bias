import { style, styleVariants } from "@vanilla-extract/css";
import { vars } from "@/shared/styles/theme.css";

export const root = style({
  position: "relative",
});

export const heading = style({
  margin: 0,
});

// 날짜 머리 그 자체가 트리거다. 버튼처럼 보이게 꾸미지 않는다 — 지면의 이름이 흐려진다.
export const trigger = style({
  display: "inline-flex",
  alignItems: "baseline",
  gap: 12,
  padding: 0,
  border: "none",
  background: "transparent",
  color: "inherit",
  font: "inherit",
  cursor: "pointer",
  borderRadius: vars.radius.sm,
  selectors: {
    "&:focus-visible": { outline: `2px solid ${vars.color.accent}`, outlineOffset: 4 },
  },
});

export const chevron = style({
  alignSelf: "center",
  color: vars.color.textFaint,
  transition: "transform 0.15s, color 0.15s",
  selectors: {
    [`${trigger}:hover &`]: { color: vars.color.text },
  },
});

export const chevronOpen = style([chevron, { transform: "rotate(180deg)" }]);

export const srOnly = style({
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
});

export const panel = style({
  position: "absolute",
  top: "calc(100% + 10px)",
  left: 0,
  zIndex: 20,
  // 320px 화면에서도 좌우 여백(18px) 안에 들어가야 한다.
  width: "min(296px, calc(100vw - 36px))",
  display: "flex",
  flexDirection: "column",
  gap: 10,
  padding: 12,
  borderRadius: vars.radius.md,
  border: `1px solid ${vars.color.border}`,
  background: vars.color.surface,
  boxShadow: "0 8px 24px rgba(0, 0, 0, 0.12)",
  outline: "none",
});

export const monthBar = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
});

export const monthButton = style({
  width: 28,
  height: 28,
  padding: 0,
});

export const monthLabel = style({
  fontSize: 14,
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  color: vars.color.text,
});

export const grid = style({
  width: "100%",
  borderCollapse: "separate",
  borderSpacing: 2,
  tableLayout: "fixed",
});

export const weekdayHead = style({
  paddingBottom: 4,
  fontSize: 11.5,
  fontWeight: 400,
  color: vars.color.textFaint,
  textAlign: "center",
});

export const cellSlot = style({
  padding: 0,
  textAlign: "center",
});

const dayBase = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  height: 34,
  borderRadius: vars.radius.sm,
  fontSize: 13,
  fontVariantNumeric: "tabular-nums",
  textDecoration: "none",
  transition: "box-shadow 0.12s, background 0.12s",
});

const dayLink = style([
  dayBase,
  {
    selectors: {
      "&:hover": { boxShadow: `inset 0 0 0 1px ${vars.color.borderHover}` },
      "&:focus-visible": { outline: `2px solid ${vars.color.accent}`, outlineOffset: 1 },
    },
  },
]);

// 명암 3단계 → model.ts의 DayTone. 유채색을 쓰지 않는다(파랑·빨강은 성향의 몫이다).
export const day = styleVariants({
  /** 비교 가능한 이슈가 있는 날. 지면색으로 채우고 잉크로 세운다. */
  comparable: [dayLink, { background: vars.color.bg, color: vars.color.text, fontWeight: 600 }],
  /** 이슈는 있지만 비교할 것이 없는 날. 채우지 않고 흐린 잉크로. 누를 수는 있다. */
  thin: [dayLink, { color: vars.color.textFaint }],
  /** 클러스터가 없는 날. 누를 수 없다. */
  empty: [dayBase, { color: vars.color.textFaint, opacity: 0.35, cursor: "default" }],
});

// 지금 보고 있는 날짜. 활성 상태는 색이 아니라 잉크 반전이다.
export const dayCurrent = style([
  dayLink,
  { background: vars.color.accent, color: vars.color.accentFg, fontWeight: 600 },
]);

export const status = style({
  minHeight: 120,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: 13,
  color: vars.color.textFaint,
});

export const legend = style({
  display: "flex",
  flexWrap: "wrap",
  gap: "4px 12px",
  margin: 0,
  padding: "8px 0 0",
  listStyle: "none",
  borderTop: `1px solid ${vars.color.border}`,
  fontSize: 11.5,
  color: vars.color.textMuted,
});

export const legendItem = style({
  display: "inline-flex",
  alignItems: "center",
  gap: 5,
});

const swatchBase = style({
  display: "inline-block",
  width: 10,
  height: 10,
  borderRadius: 2,
});

export const swatch = styleVariants({
  comparable: [
    swatchBase,
    { background: vars.color.bg, boxShadow: `inset 0 0 0 1px ${vars.color.text}` },
  ],
  thin: [swatchBase, { boxShadow: `inset 0 0 0 1px ${vars.color.textFaint}` }],
  empty: [swatchBase, { boxShadow: `inset 0 0 0 1px ${vars.color.textFaint}`, opacity: 0.35 }],
});
