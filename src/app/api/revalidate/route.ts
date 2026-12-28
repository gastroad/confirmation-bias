import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { isRevalidatableTag } from "@server/cache";

// 파이프라인(cluster-daily)은 GitHub Actions에서 DB에 직접 쓴다. 앱은 데이터가 바뀐 것을 모르므로
// 끝나면 여기를 불러 캐시를 비운다 → docs/agent/caching.md의 "바뀔 때만 비운다"
//
// 토큰이 없으면 아무도 못 부른다. 허용한 태그만 받는다 — 남이 캐시를 마음대로 비우면 DB가 깬다.

const sha256 = (s: string) => createHash("sha256").update(s).digest();

function authorized(req: Request, secret: string): boolean {
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  // 해시를 비교해 길이가 달라도 같은 시간에 끝나게 한다.
  return timingSafeEqual(sha256(given), sha256(secret));
}

export async function POST(req: Request) {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret) return Response.json({ error: "not configured" }, { status: 503 });
  if (!authorized(req, secret)) return Response.json({ error: "unauthorized" }, { status: 401 });

  const { tags } = (await req.json().catch(() => ({}))) as { tags?: unknown };
  if (!Array.isArray(tags) || tags.length === 0 || !tags.every(isRevalidatableTag)) {
    return Response.json(
      { error: "tags must be daily, archive or day:YYYY-MM-DD" },
      { status: 400 }
    );
  }

  // 외부 시스템이 Route Handler를 부르는 경우 Next 문서가 권하는 즉시 만료.
  // "max"(stale-while-revalidate)면 바로 뒤의 캐시 채우기 요청이 옛 값을 받아 간다.
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
  return Response.json({ revalidated: tags });
}
