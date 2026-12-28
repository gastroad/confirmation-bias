// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const revalidateTag = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidateTag }));

const { POST } = await import("./route");

const call = (body: unknown, token?: string) =>
  POST(
    new Request("http://localhost/api/revalidate", {
      method: "POST",
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: JSON.stringify(body),
    })
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("REVALIDATE_SECRET", "s3cret");
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/revalidate", () => {
  it("토큰이 맞으면 태그를 즉시 만료시킨다", async () => {
    const res = await call({ tags: ["daily", "day:2026-12-27"] }, "s3cret");
    expect(res.status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledWith("daily", { expire: 0 });
    expect(revalidateTag).toHaveBeenCalledWith("day:2026-12-27", { expire: 0 });
  });

  it("토큰이 없거나 틀리면 401이고 아무것도 비우지 않는다", async () => {
    expect((await call({ tags: ["daily"] })).status).toBe(401);
    expect((await call({ tags: ["daily"] }, "wrong")).status).toBe(401);
    expect((await call({ tags: ["daily"] }, "s3cret-longer")).status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("서버에 토큰이 설정돼 있지 않으면 503 — 빈 토큰으로 열리지 않는다", async () => {
    vi.stubEnv("REVALIDATE_SECRET", "");
    expect((await call({ tags: ["daily"] }, "")).status).toBe(503);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("허용하지 않은 태그가 하나라도 있으면 400이고 아무것도 비우지 않는다", async () => {
    for (const tags of [["daily", "clusters"], ["day:2026-1-1"], [], "daily"]) {
      expect((await call({ tags }, "s3cret")).status).toBe(400);
    }
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});
