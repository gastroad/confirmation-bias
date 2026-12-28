import { LEANING_GROUP_LABELS, tiltSide } from "../model";
import type { LeaningGroup, TiltSide } from "../model";
import { TILT_COLORS } from "../leaning-colors";
import * as styles from "./TiltLabel.css";

interface Props {
  /** 진보 비율 − 보수 비율 (%p) */
  tilt: number;
  /**
   * 단위(%p)까지 적는다. 좁은 카드 한 줄에서는 생략해 자리를 아끼고,
   * 수치가 주장인 자리(주간 리포트)에서는 붙인다.
   */
  showUnit?: boolean;
  /**
   * 이 진영만 다룬 이슈면 수치 대신 "중도만"이라고 적는다. 중도만 다룬 이슈는 tilt가 0이라
   * "균형"이 되는데, 실제로는 진보·보수가 둘 다 침묵한 것이다.
   */
  only?: LeaningGroup | null;
}

const ONLY_COLOR: Record<LeaningGroup, TiltSide> = {
  progressive: "progressive",
  neutral: "balanced",
  conservative: "conservative",
};

/** "보수 +20" / "균형" / "중도만". 막대가 말하는 것을 수치로 한 번 더 못박는다. */
export function TiltLabel({ tilt, showUnit = false, only = null }: Props) {
  const side = only ? ONLY_COLOR[only] : tiltSide(tilt);
  const text = only
    ? `${LEANING_GROUP_LABELS[only]}만`
    : side === "balanced"
      ? "균형"
      : `${LEANING_GROUP_LABELS[side]} +${Math.round(Math.abs(tilt))}${showUnit ? "%p" : ""}`;

  return (
    <span className={styles.root} style={{ color: TILT_COLORS[side] }}>
      {text}
    </span>
  );
}
