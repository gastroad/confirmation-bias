import { unstable_cache } from "next/cache";
import { findDaySummaries, findDaySummary } from "@server/queries/days";
import { countIndexableClusters, countIndexableClustersByDay } from "@server/queries/clusters";
import { CACHE_TAGS, CACHE_TTL, DTO_VERSION, cachePolicyFor } from "@server/cache";
import { INDEX_CRITERIA, toDaySummary } from "@/entities/cluster";
import type { DaySummary } from "@/entities/cluster";
import { adjacentBucketDates } from "@/shared/lib/bucket-date";

/**
 * 날짜 내비게이션이 쓰는 값들. 홈과 `/d/[date]`가 공유한다.
 *
 * **Date를 넘기지 않고 ISO 문자열로 주고받는다** — `unstable_cache`는 반환값을 JSON
 * 직렬화하므로 Date가 문자열로 돌아온다. 어차피 화면은 "YYYY-MM-DD"만 쓴다.
 */
export interface DayNavData {
  date: string;
  prevDate: string | null;
  nextDate: string | null;
  clusterCount: number;
  articleCount: number;
  /** 색인 기준을 넘긴 클러스터 수. 0이면 이 날짜 페이지는 색인에서 뺀다. */
  indexableClusterCount: number;
}

/**
 * 데이터가 있는 날짜 전부(최신순). `/api/days`(달력)·최신 날짜·앞뒤 날짜가 이 한 항목을 쓴다.
 * 새 날짜가 생길 때 바뀐다 → `daily`. 날짜별 색인 대상 수는 저작권 차단·백필로도 바뀌므로
 * `archive`도 단다(둘 다 드물다).
 */
export const getDaySummaries = unstable_cache(
  async (): Promise<DaySummary[]> => {
    const [days, indexable] = await Promise.all([
      findDaySummaries(),
      countIndexableClustersByDay(INDEX_CRITERIA),
    ]);
    const indexableByDay = new Map(indexable.map((r) => [r.bucketDate.getTime(), r.count]));
    return days.map((d) => toDaySummary(d, indexableByDay.get(d.bucketDate.getTime()) ?? 0));
  },
  ["days", DTO_VERSION],
  { revalidate: CACHE_TTL.daily, tags: [CACHE_TAGS.daily, CACHE_TAGS.archive] }
);

/** 데이터가 있는 가장 최근 날짜("YYYY-MM-DD"). 없으면 null. */
export async function getLatestDate(): Promise<string | null> {
  return (await getDaySummaries())[0]?.date ?? null;
}

type DaySnapshot = Pick<DayNavData, "clusterCount" | "articleCount" | "indexableClusterCount">;

/**
 * 그 날짜의 건수. **클러스터링이 끝나면 굳는다** → 만료 없음(`archive` + `day:*`).
 * 앞뒤 날짜는 여기 넣지 않는다 — 새 날짜가 생기면 바로 전 최신 날짜의 "다음"이 바뀌므로,
 * 그것까지 넣으면 지난 날짜 페이지 전부를 매일 다시 읽어야 한다.
 */
function getDaySnapshot(dateIso: string): Promise<DaySnapshot> {
  return unstable_cache(
    async (dateIso: string): Promise<DaySnapshot> => {
      const bucket = new Date(`${dateIso}T00:00:00Z`);
      const [summary, indexableClusterCount] = await Promise.all([
        findDaySummary(bucket),
        countIndexableClusters(INDEX_CRITERIA, { bucketDate: bucket }),
      ]);
      return {
        clusterCount: summary?.clusterCount ?? 0,
        articleCount: summary?.articleCount ?? 0,
        indexableClusterCount,
      };
    },
    ["day-snapshot", DTO_VERSION],
    cachePolicyFor(dateIso)
  )(dateIso);
}

export async function getDayNav(dateIso: string): Promise<DayNavData> {
  const [days, snapshot] = await Promise.all([getDaySummaries(), getDaySnapshot(dateIso)]);
  const { prev, next } = adjacentBucketDates(
    days.map((d) => d.date),
    dateIso
  );
  return { date: dateIso, prevDate: prev, nextDate: next, ...snapshot };
}
