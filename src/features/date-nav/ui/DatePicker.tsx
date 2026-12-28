"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { clusterQueryKeys, fetchDays } from "@/entities/cluster";
import { Button, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "@/shared/ui";
import { formatBucketDateLabel } from "@/shared/lib/bucket-date";
import {
  buildCalendarMonth,
  datePath,
  formatMonthLabel,
  monthOf,
  shiftMonth,
  type CalendarCell,
  type DayTone,
} from "../model";
import * as styles from "./DatePicker.css";

const WEEKDAY_HEADERS = ["일", "월", "화", "수", "목", "금", "토"] as const;

// 날짜 목록은 하루 한 번 바뀐다. 한 번 받으면 세션 동안 다시 받을 이유가 거의 없다.
const DAYS_STALE_MS = 10 * 60 * 1000;

const TONE_LABEL: Record<DayTone, string> = {
  comparable: "비교 가능한 이슈 있음",
  thin: "비교 가능한 이슈 없음",
  empty: "수집된 이슈 없음",
};

interface DatePickerProps {
  /** 지금 보고 있는 날짜 "YYYY-MM-DD" */
  date: string;
  /** 날짜를 옮겨도 언론사 필터를 유지한다. */
  outletIds: string[];
  /** 트리거에 그릴 날짜 표기. 서버가 포맷해 넘긴다. */
  children: ReactNode;
}

/**
 * 날짜 머리를 누르면 여는 달력. 날짜 목록은 **열 때 받는다**(`/api/days`) — 페이지마다 수백 일치를
 * 초기 HTML에 싣지 않으려는 것이다. 포인터가 올라오거나 포커스가 닿으면 미리 받아 둔다.
 */
export function DatePicker({ date, outletIds, children }: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => monthOf(date));
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const queryClient = useQueryClient();

  const daysQuery = useQuery({
    queryKey: clusterQueryKeys.days(),
    queryFn: fetchDays,
    enabled: open,
    staleTime: DAYS_STALE_MS,
  });

  function prefetch() {
    void queryClient.prefetchQuery({
      queryKey: clusterQueryKeys.days(),
      queryFn: fetchDays,
      staleTime: DAYS_STALE_MS,
    });
  }

  function toggle() {
    // 다시 열 때는 언제나 보고 있는 날짜의 달에서 시작한다.
    if (!open) setMonth(monthOf(date));
    setOpen((v) => !v);
  }

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const days = daysQuery.data;

  // 열리고 데이터가 그려지면 지금 날짜 칸(없으면 패널)으로 포커스를 옮긴다.
  useEffect(() => {
    if (!open || !days) return;
    const panel = panelRef.current;
    const current = panel?.querySelector<HTMLElement>('[aria-current="date"]');
    (current ?? panel)?.focus();
  }, [open, days]);

  // 데이터가 있는 기간 밖으로는 넘기지 않는다. 목록은 최신순이다.
  const firstMonth = days && days.length > 0 ? monthOf(days[days.length - 1].date) : month;
  const lastMonth = days && days.length > 0 ? monthOf(days[0].date) : month;

  return (
    <div className={styles.root} ref={rootRef}>
      <h2 className={styles.heading}>
        <button
          ref={triggerRef}
          type="button"
          className={styles.trigger}
          onClick={toggle}
          onPointerEnter={prefetch}
          onFocus={prefetch}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
        >
          {children}
          <ChevronDownIcon size={16} className={open ? styles.chevronOpen : styles.chevron} />
          <span className={styles.srOnly}>— 달력에서 날짜 고르기</span>
        </button>
      </h2>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          className={styles.panel}
          role="dialog"
          aria-label="날짜 고르기"
          tabIndex={-1}
        >
          <div className={styles.monthBar}>
            <Button
              variant="secondary"
              size="xs"
              className={styles.monthButton}
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              disabled={month <= firstMonth}
              aria-label="이전 달"
            >
              <ChevronLeftIcon size={14} />
            </Button>
            <span className={styles.monthLabel} aria-live="polite">
              {formatMonthLabel(month)}
            </span>
            <Button
              variant="secondary"
              size="xs"
              className={styles.monthButton}
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              disabled={month >= lastMonth}
              aria-label="다음 달"
            >
              <ChevronRightIcon size={14} />
            </Button>
          </div>

          {days ? (
            <table className={styles.grid}>
              <thead>
                <tr>
                  {WEEKDAY_HEADERS.map((w) => (
                    <th key={w} scope="col" className={styles.weekdayHead}>
                      {w}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {buildCalendarMonth(month, days).map((week, i) => (
                  <tr key={i}>
                    {week.map((cell, j) => (
                      <td key={j} className={styles.cellSlot}>
                        {cell && (
                          <DayCell
                            cell={cell}
                            current={cell.date === date}
                            href={datePath(cell.date, outletIds)}
                            onNavigate={() => setOpen(false)}
                          />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className={styles.status}>
              {daysQuery.isError ? "날짜를 불러오지 못했습니다" : "날짜를 불러오는 중…"}
            </p>
          )}

          <ul className={styles.legend} aria-label="명암 범례">
            <li className={styles.legendItem}>
              <span className={styles.swatch.comparable} aria-hidden />
              비교 가능한 이슈
            </li>
            <li className={styles.legendItem}>
              <span className={styles.swatch.thin} aria-hidden />
              이슈만
            </li>
            <li className={styles.legendItem}>
              <span className={styles.swatch.empty} aria-hidden />
              없음
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}

function DayCell({
  cell,
  current,
  href,
  onNavigate,
}: {
  cell: CalendarCell;
  current: boolean;
  href: string;
  onNavigate: () => void;
}) {
  const label = `${formatBucketDateLabel(cell.date)} · ${TONE_LABEL[cell.tone]}`;

  // 클러스터가 없는 날은 열어도 "수집된 기사가 없습니다"뿐이라 이동시키지 않는다.
  if (cell.tone === "empty") {
    return (
      <span className={styles.day.empty} aria-label={label}>
        {cell.day}
      </span>
    );
  }

  return (
    <Link
      href={href}
      className={current ? styles.dayCurrent : styles.day[cell.tone]}
      aria-label={label}
      aria-current={current ? "date" : undefined}
      onClick={onNavigate}
    >
      {cell.day}
    </Link>
  );
}
