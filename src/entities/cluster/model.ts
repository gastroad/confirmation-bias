import type {
  Leaning,
  LeaningDistribution,
  LeaningGroupRatios,
} from "@/entities/outlet/@x/cluster";
import type { ArticleWithOutlet } from "@/entities/article/@x/cluster";

export interface ClusterSummary {
  id: string;
  representativeTitle: string;
  summary: string | null;
  /** 이 클러스터가 속한 KST 하루 ("YYYY-MM-DD") */
  bucketDate: string;
  articleCount: number;
  /**
   * 편중 계산에 반영된 기사 수. 매체당 `OUTLET_ARTICLE_CAP`건까지만 세므로 `articleCount`
   * 이하다. 주간 리포트의 표본 하한이 이 값을 본다 — 한 매체가 18건을 낸 이슈는 "기사 20건"
   * 이어도 비교의 표본은 5건이다.
   */
  countedArticleCount: number;
  /** 이 사건을 다룬 서로 다른 언론사 수 */
  outletCount: number;
  latestPublishedAt: string;
  /** **반영 기사 수**의 성향 분포(매체당 상한 적용). 막대와 `tilt`가 이걸 쓴다 */
  leaningDistribution: LeaningDistribution;
  leaningGroupRatios: LeaningGroupRatios;
  /** 진보 비율 − 보수 비율 (%p, 반영 기사 수 기준). 중심선에서 어느 쪽으로 얼마나 벗어났는지 */
  tilt: number;
  /**
   * 기사 전부가 사진 캡션인가. 참이면 색인 기준을 넘어도 색인하지 않는다 → `isIndexableCluster`.
   * 판정은 파이프라인이 한다(캡션 판정이 `server/clustering/representative.ts`에 있다).
   */
  photoOnly: boolean;
}

export interface ClusterDetail extends ClusterSummary {
  articles: ArticleWithOutlet[];
  /**
   * 달린 댓글 수. 색인 기준 미달 페이지를 404로 내릴 때 **예외 판정에만** 쓴다
   * (사람이 쓴 글이 달린 페이지는 남긴다) → `shouldRemoveCluster`
   */
  commentCount: number;
}

/** 커서 페이지네이션 응답 (무한 스크롤) */
export interface ClustersPage {
  items: ClusterSummary[];
  nextCursor: string | null;
}

/** 날짜 내비게이션용 하루 요약 */
export interface DaySummary {
  /** "YYYY-MM-DD" (KST 기준일) */
  date: string;
  clusterCount: number;
  articleCount: number;
  /** 색인 기준을 넘긴("비교 가능한") 클러스터 수. 달력이 날짜의 명암을 이것으로 가른다. */
  indexableClusterCount: number;
}

/** 필터 적용된 목록 전체 집계 (StatsBar용) */
export interface ClusterStats {
  clusterCount: number;
  articleCount: number;
  /**
   * 색인 기준을 넘긴(= 비교가 성립하는) 이슈 수. **범위 전체 기준**이다 —
   * 목록 머리가 이 값을 적으므로 무한 스크롤로 더 불러와도 흔들리지 않는다.
   */
  indexableClusterCount: number;
  /** 클러스터마다 매체당 상한을 적용해 합친 분포. 이슈 카드의 막대와 같은 규칙이다 */
  leaningDistribution: LeaningDistribution;
  dominantLeaning: Leaning | null;
}

/**
 * 색인 기준 — **기사 3건 이상 & 언론사 2곳 이상**(성향이 분류된 매체가 최소 한 곳).
 *
 * 2026-08-25 AdSense 심사에서 "복제된 콘텐츠"·"가치가 별로 없는 콘텐츠" 두 건을 통보받았다.
 * 원인은 클러스터 1만여 개를 **전량 색인**한 것이다. 실측(2026-08-27)으로 기사 1건짜리가
 * 61%, 등장 성향이 한쪽뿐인 게 75%였다 — 즉 "성향별 비교"라는 이 서비스의 부가가치가
 * 아예 성립하지 않는 페이지가 대부분이었고, 심사자가 무작위로 열면 그런 껍데기가 나왔다.
 *
 * **2026-12-28 — "진영 2개 이상"을 "언론사 2곳 이상"으로 넓혔다.** 한 진영 여러 매체가 다뤘는데
 * 다른 진영은 아무도 안 다뤘다는 것 자체가 이 서비스의 인사이트다(침묵). 언론사 1곳만 쓴 기사는
 * 그 매체의 단독 기사일 뿐이라 여전히 뺀다. 진영이 2개면 매체도 2곳 이상이므로 **예전 통과
 * 집합을 그대로 포함하고** "같은 진영 2곳 이상"만 더해진다. 실측(2026-12, 5,203개)으로
 * 773 → 865(+92, 하루 ~3.4). 기사 3건 하한은 두 진영 이슈와 똑같이 적용한다 — 하한 없이는
 * +311이지만 그중 219개가 "두 매체가 1건씩" 낸 2건짜리다.
 * → docs/agent/adsense-compliance.md의 P0-6-c
 *
 * 기준 미달 페이지는 404다(댓글이 달린 것만 예외) → `shouldRemoveCluster`.
 */
export const INDEX_MIN_ARTICLES = 3;
export const INDEX_MIN_OUTLETS = 2;
