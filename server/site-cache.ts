// 배포된 사이트의 캐시를 비우는 클라이언트. 파이프라인·백필 스크립트가 쓴다(Next 런타임 밖).
// 받는 쪽은 src/app/api/revalidate/route.ts → docs/agent/caching.md의 "바뀔 때만 비운다"

/** 기본은 프로덕션. 프리뷰나 로컬 dev를 비우려면 `NEXT_PUBLIC_SITE_URL`로 바꾼다. */
export function siteOrigin(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.confirmationbias.app").replace(
    /\/$/,
    ""
  );
}

export type RevalidateResult =
  | { ok: true; tags: string[] }
  | { ok: false; reason: "no-secret" }
  | { ok: false; reason: "http"; status: number; body: string };

export async function revalidateSiteCache(tags: string[]): Promise<RevalidateResult> {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret) return { ok: false, reason: "no-secret" };

  const res = await fetch(`${siteOrigin()}/api/revalidate`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ tags }),
  });
  if (!res.ok) return { ok: false, reason: "http", status: res.status, body: await res.text() };
  return { ok: true, tags };
}

/** 백필 스크립트가 끝에 부른다. 확정 캐시는 만료가 없어 비우지 않으면 고친 값이 영영 안 보인다. */
export async function revalidateAfterBackfill(): Promise<void> {
  const r = await revalidateSiteCache(["archive", "daily"]);
  if (r.ok) {
    console.log("🧹 사이트 캐시를 비웠습니다(archive · daily). 다음 요청부터 고친 값이 보인다.");
    return;
  }
  console.warn(
    r.reason === "no-secret"
      ? "\n⚠️  REVALIDATE_SECRET이 없어 사이트 캐시를 비우지 못했습니다. 고친 값이 화면에 보이려면\n" +
          "   .env에 REVALIDATE_SECRET을 넣고 `npm run cache:refresh -- --all`을 돌리세요."
      : `\n⚠️  사이트 캐시 비우기 실패(HTTP ${r.status}): ${r.body}\n` +
          "   `npm run cache:refresh -- --all`로 다시 시도하세요."
  );
  process.exitCode = 1;
}
