"use client";

import Link from "next/link";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  LeaningBar,
  TILT_BALANCE_THRESHOLD,
  calcTilt,
  calcLeaningGroupRatios,
  tiltSide,
  LEANING_GROUP_LABELS,
} from "@/entities/outlet";
import {
  ClusterCard,
  INDEX_MIN_ARTICLES,
  INDEX_MIN_OUTLETS,
  clusterQueryKeys,
  fetchClustersPage,
  fetchClusterStats,
  partitionByIndexable,
  type ClusterSummary,
} from "@/entities/cluster";
import { useInfiniteScroll } from "@/shared/lib/useInfiniteScroll";
import { Button, Skeleton } from "@/shared/ui";
import * as styles from "./ClusterFeed.css";

const SKELETON_COUNT = 5;

/**
 * 하루 전체 스펙트럼. 숫자 세 칸 대신 한 문장 판단과 막대 하나로 말한다.
 * 목록의 막대와 같은 기하학을 쓰므로 "아래 이슈들의 합"으로 읽힌다.
 */
function DaySpectrum({ outletIds, date }: { outletIds: string[]; date?: string }) {
  const { data } = useQuery({
    queryKey: clusterQueryKeys.stats(outletIds, date),
    queryFn: () => fetchClusterStats(outletIds, date),
  });

  if (!data) {
    return (
      <div className={styles.daySpectrum}>
        <Skeleton width="70%" height={18} />
        <div className={styles.dayTrack}>
          <Skeleton width="100%" height={18} radius={2} />
        </div>
      </div>
    );
  }

  const tilt = calcTilt(calcLeaningGroupRatios(data.leaningDistribution));

  return (
    <div className={styles.daySpectrum}>
      <p className={styles.lede}>
        <b>{data.articleCount.toLocaleString()}건</b>의 기사가{" "}
        <b>{data.clusterCount.toLocaleString()}개 사건</b>으로 묶였습니다.{" "}
        <DayVerdict tilt={tilt} />
      </p>
      <div className={styles.dayTrack}>
        <LeaningBar distribution={data.leaningDistribution} showLabels large />
      </div>
    </div>
  );
}

function DayVerdict({ tilt }: { tilt: number }) {
  const side = tiltSide(tilt);
  if (side === "balanced") return <>진영 간 보도량은 균형에 가깝습니다.</>;
  const name =
    side === "progressive" ? LEANING_GROUP_LABELS.progressive : LEANING_GROUP_LABELS.conservative;
  const other =
    side === "progressive" ? LEANING_GROUP_LABELS.conservative : LEANING_GROUP_LABELS.progressive;
  return (
    <>
      {name} 성향 매체가 {other}보다 <b>{Math.abs(tilt).toFixed(1)}%p</b> 많이 썼습니다.
    </>
  );
}

/** 중심선을 관통시키는 껍데기만 여기 있다. 카드 내용은 entities/cluster가 그린다. */
function FeedCard({ cluster }: { cluster: ClusterSummary }) {
  return (
    <Link href={`/clusters/${cluster.id}`} className={styles.card}>
      <ClusterCard cluster={cluster} />
    </Link>
  );
}

function ClusterCardSkeleton() {
  return (
    <div className={styles.skeletonCard}>
      <Skeleton width="70%" height={16} />
      <Skeleton width="100%" height={11} radius={2} />
      <Skeleton width="42%" height={11} />
    </div>
  );
}

function SkeletonList() {
  return (
    <ul className={styles.list}>
      {Array.from({ length: SKELETON_COUNT }).map((_, i) => (
        <li key={i}>
          <ClusterCardSkeleton />
        </li>
      ))}
    </ul>
  );
}

interface ClusterFeedProps {
  /** 지정하면 그 KST 하루만 보여준다. 없으면 전 기간 최신순. */
  date?: string;
  /**
   * 언론사 필터. **`useSearchParams`로 직접 읽지 않고 페이지에서 받는다** — 그 훅을 부르는
   * 순간 이 서브트리가 셸에서 떨어져 나가 `<div hidden>`으로 지연 렌더되고, 초기 HTML에
   * 이슈가 한 건도 남지 않는다(그래서 광고가 뜨는 페이지의 본문이 132자였다).
   * 필터를 바꾸면 `OutletFilter`가 URL을 갈아 서버가 다시 그리므로 값은 그대로 따라온다.
   * → src/app/_feed-seed.ts
   */
  outletIds?: string[];
}

export function ClusterFeed({ date, outletIds = [] }: ClusterFeedProps = {}) {
  const isFiltered = outletIds.length > 0;

  const { data, isLoading, isError, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useInfiniteQuery({
      queryKey: clusterQueryKeys.page(outletIds, date),
      queryFn: ({ pageParam }) => fetchClustersPage({ cursor: pageParam, outletIds, date }),
      initialPageParam: null as string | null,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
    });

  const sentinelRef = useInfiniteScroll<HTMLDivElement>({
    onLoadMore: () => fetchNextPage(),
    enabled: hasNextPage && !isFetchingNextPage,
  });

  // DaySpectrum과 같은 쿼리 키라 react-query가 합쳐 준다(추가 요청 없음).
  const { data: stats } = useQuery({
    queryKey: clusterQueryKeys.stats(outletIds, date),
    queryFn: () => fetchClusterStats(outletIds, date),
  });

  const clusters = data?.pages.flatMap((p) => p.items) ?? [];
  // 색인 기준으로 가른다 — thin 쪽은 상세 페이지가 404라 **링크를 걸 수 없다**.
  // 단독 보도(언론사 1곳) 기준으로 가르면 비색인인데 2개사 이상인 것(2건짜리·사진만)이
  // 본 목록에 남아 깨진 링크가 된다 → entities/cluster의 partitionByIndexable
  // 한 진영만 다룬 이슈(같은 진영 2곳 이상)는 comparable에 함께 들어온다 — 칸을 따로 두지 않는다.
  const { comparable, thin } = partitionByIndexable(clusters);

  return (
    <>
      <DaySpectrum outletIds={outletIds} date={date} />

      <section>
        <div className={styles.listHead}>
          {/* **범위 전체 기준**이다(`stats`). 불러온 페이지로 세면 스크롤할 때마다 숫자가
              바뀐다 — 아래 접힌 블록의 건수가 "불러온 것"이라 둘은 다른 수다. */}
          <span>
            비교 가능한 이슈 <b>{stats ? stats.indexableClusterCount.toLocaleString() : "—"}</b>
            {stats && stats.clusterCount > stats.indexableClusterCount && (
              <span className={styles.headAside}>
                {" · 그 외 "}
                {(stats.clusterCount - stats.indexableClusterCount).toLocaleString()}
              </span>
            )}
          </span>
          <span>중도 기준 · ±{TILT_BALANCE_THRESHOLD}%p 이내는 균형</span>
        </div>

        {isLoading ? (
          <SkeletonList />
        ) : isError ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>목록을 불러오지 못했습니다.</p>
            <Button
              variant="secondary"
              size="sm"
              className={styles.retryAction}
              onClick={() => refetch()}
            >
              다시 시도
            </Button>
          </div>
        ) : clusters.length === 0 ? (
          <div className={styles.emptyState}>
            {isFiltered ? (
              <>
                <p className={styles.emptyTitle}>선택한 언론사가 보도한 이슈가 없습니다.</p>
                <p className={styles.emptyHint}>필터를 조정해 보세요.</p>
              </>
            ) : date ? (
              <>
                <p className={styles.emptyTitle}>이 날짜에는 수집된 이슈가 없습니다.</p>
                <p className={styles.emptyHint}>다른 날짜를 선택해 보세요.</p>
              </>
            ) : (
              <>
                <p className={styles.emptyTitle}>데이터가 없습니다.</p>
                <p className={styles.emptyHint}>
                  <code className={styles.code}>npm run collect</code> 로 기사를 수집해주세요.
                </p>
              </>
            )}
          </div>
        ) : (
          <>
            {comparable.length > 0 && (
              <ul className={styles.list}>
                {comparable.map((c) => (
                  <li key={c.id}>
                    <FeedCard cluster={c} />
                  </li>
                ))}
              </ul>
            )}

            {/* 기준 미달 이슈. **링크를 걸지 않는다** — 상세 페이지가 404다.
                감추는 게 아니라 분류하는 것이므로 건수와 제목은 그대로 밝힌다(P1-3). */}
            {thin.length > 0 && (
              <details className={styles.soloBlock}>
                <summary className={styles.soloSummary}>
                  비교가 성립하지 않는 이슈 <b>{thin.length}</b>건
                  <span className={styles.soloHint}>
                    기사 {INDEX_MIN_ARTICLES}건 미만이거나 언론사 {INDEX_MIN_OUTLETS}곳 미만 · 개별
                    페이지 없음
                  </span>
                </summary>
                <ul className={styles.soloList}>
                  {thin.map((c) => (
                    <li key={c.id}>
                      <div className={styles.thinItem}>
                        <span className={styles.soloTitle}>{c.representativeTitle}</span>
                        <span className={styles.soloCount}>
                          {c.articleCount}건 · {c.outletCount}개사
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {isFetchingNextPage && <SkeletonList />}
            <div ref={sentinelRef} className={styles.sentinel} aria-hidden />
            {!hasNextPage && <p className={styles.status}>모든 이슈를 불러왔습니다</p>}
          </>
        )}
      </section>
    </>
  );
}
