import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as preferencesGet, POST as preferencesPost } from "@/app/api/crm/warm-reconnect/preferences/route";
import { GET as unsubscribeGet, POST as unsubscribePost } from "@/app/api/crm/warm-reconnect/unsubscribe/route";
import { GET as oneClickGet, POST as oneClickPost } from "@/app/api/crm/warm-reconnect/unsubscribe/[token]/route";
import {
  globallyUnsubscribeWarmReconnectCapability,
  processWarmReconnectPreferenceMutation,
} from "@/lib/crm/warm-reconnect-preferences";

vi.mock("@/lib/crm/warm-reconnect-preferences", () => ({
  globallyUnsubscribeWarmReconnectCapability: vi.fn(),
  processWarmReconnectPreferenceMutation: vi.fn(),
}));

const processMock = vi.mocked(processWarmReconnectPreferenceMutation);
const unsubscribeMock = vi.mocked(globallyUnsubscribeWarmReconnectCapability);
const token = "t".repeat(43);

function expectedResult(overrides: Record<string, unknown> = {}) {
  return {
    ok: true as const,
    message: "Saved.",
    available: true,
    expired: false,
    canUpdatePreferences: true,
    canUnsubscribe: true,
    globallyUnsubscribed: false,
    topics: {
      rosser_gallery: true,
      rt_solutions: false,
    },
    ...overrides,
  };
}

function expectPrivacyHeaders(response: Response) {
  expect(response.headers.get("cache-control")).toBe("private, no-store, max-age=0");
  expect(response.headers.get("pragma")).toBe("no-cache");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("x-frame-options")).toBe("DENY");
  expect(response.headers.get("set-cookie")).toBeNull();
  expect(response.headers.get("location")).toBeNull();
}

describe("public warm reconnect preference routes", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    processMock.mockResolvedValue(expectedResult());
    unsubscribeMock.mockResolvedValue(expectedResult({ globallyUnsubscribed: true }));
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("keeps every GET inert and returns privacy headers", async () => {
    const responses = await Promise.all([
      preferencesGet(),
      unsubscribeGet(),
      oneClickGet(),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(200);
      expectPrivacyHeaders(response);
      expect(JSON.stringify(await response.json())).not.toContain(token);
    }
    expect(processMock).not.toHaveBeenCalled();
    expect(unsubscribeMock).not.toHaveBeenCalled();
  });

  it("accepts a fragment-derived preference token only in a bounded JSON POST body", async () => {
    const response = await preferencesPost(
      new Request("http://localhost/api/crm/warm-reconnect/preferences", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "inspect", token }),
      }) as never
    );
    expect(response.status).toBe(200);
    expectPrivacyHeaders(response);
    expect(processMock).toHaveBeenCalledWith({ action: "inspect", token });
    expect(await response.json()).toMatchObject({ available: true });
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain(token);
  });

  it("returns the same generic envelope for malformed and unknown requests", async () => {
    processMock.mockResolvedValue(expectedResult({ available: false }));
    const malformed = await preferencesPost(
      new Request("http://localhost/api/crm/warm-reconnect/preferences", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: token,
      }) as never
    );
    const unknown = await preferencesPost(
      new Request("http://localhost/api/crm/warm-reconnect/preferences", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "inspect", token }),
      }) as never
    );
    expect(malformed.status).toBe(unknown.status);
    expect(await malformed.json()).toMatchObject({ ok: true, available: false });
    expect(await unknown.json()).toMatchObject({ ok: true, available: false });
  });

  it("accepts explicit choices for exactly the two current businesses", async () => {
    const mutation = {
      action: "save_preferences",
      token,
      requestId: "two-business-choice-1",
      topics: { rosser_gallery: true, rt_solutions: true },
    };
    const response = await preferencesPost(
      new Request("http://localhost/api/crm/warm-reconnect/preferences", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(mutation),
      }) as never
    );
    expect(response.status).toBe(200);
    expect(processMock).toHaveBeenCalledWith(mutation);
    expectPrivacyHeaders(response);
  });

  it.each([
    { rosser_gallery: true, rt_solutions: false, marcus_rosser_art: true },
    { rosser_gallery: true, rt_solutions: false, marcus_rosser_art: false },
    { rosser_gallery: true },
    { rosser_gallery: "true", rt_solutions: false },
    { rosser_gallery: true, rt_solutions: false, unknown: true },
  ])("rejects retired, extra, missing, or non-boolean choices: %j", async (topics) => {
    const response = await preferencesPost(
      new Request("http://localhost/api/crm/warm-reconnect/preferences", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "save_preferences", token, requestId: "invalid-topics-1", topics }),
      }) as never
    );
    expect(processMock).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({
      available: false,
      topics: { rosser_gallery: false, rt_solutions: false },
    });
    expectPrivacyHeaders(response);
  });

  it("processes human unsubscribe tokens from POST bodies without reflecting capability data", async () => {
    const response = await unsubscribePost(
      new Request("http://localhost/api/crm/warm-reconnect/unsubscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      }) as never
    );
    expect(unsubscribeMock).toHaveBeenCalledWith(token);
    expect(JSON.stringify(await response.json())).not.toContain(token);
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain(token);
    expectPrivacyHeaders(response);
  });

  it("implements RFC 8058 one-click as exact form POST with unsubscribe-only scope", async () => {
    const request = new Request(
      `http://localhost/api/crm/warm-reconnect/unsubscribe/${token}`,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      }
    );
    const response = await oneClickPost(request as never, {
      params: Promise.resolve({ token }),
    });

    expect(response.status).toBe(200);
    expectPrivacyHeaders(response);
    expect(unsubscribeMock).toHaveBeenCalledWith(token, {
      requiredScope: "unsubscribe_only",
    });
    expect(JSON.stringify(await response.json())).not.toContain(token);
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain(token);
  });

  it("accepts the standard multipart form with a case-sensitive boundary", async () => {
    const boundary = "MixedCaseBoundary";
    const content = [
      "--" + boundary,
      'Content-Disposition: form-data; name="List-Unsubscribe"',
      "",
      "One-Click",
      "--" + boundary + "--",
      "",
    ].join("\r\n");
    const request = new Request("https://example.invalid/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=" + boundary },
      body: content,
    });
    const response = await oneClickPost(request as never, { params: Promise.resolve({ token }) });
    expect(response.status).toBe(200);
    expectPrivacyHeaders(response);
    expect(unsubscribeMock).toHaveBeenCalledExactlyOnceWith(token, { requiredScope: "unsubscribe_only" });
  });

  it("ignores ambiguous, malformed, oversized and non-text multipart forms", async () => {
    const forms = Array.from({ length: 6 }, () => new FormData());
    for (const form of forms) form.append("List-Unsubscribe", "One-Click");
    forms[0].append("List-Unsubscribe", "One-Click");
    forms[1].append("extra", "ignored");
    forms[2].set("List-Unsubscribe", "no");
    forms[3].set("List-Unsubscribe", new Blob(["One-Click"]));
    forms[4].set("List-Unsubscribe", "x".repeat(1025));
    for (const body of [...forms, "bad multipart"]) {
      const request = new Request("https://example.invalid/unsubscribe" + (body === forms[5] ? "?test=1" : ""), {
        method: "POST",
        headers: typeof body === "string" ? { "content-type": "multipart/form-data" } : {},
        body,
      });
      const response = await oneClickPost(request as never, { params: Promise.resolve({ token }) });
      expectPrivacyHeaders(response);
    }
    expect(unsubscribeMock).not.toHaveBeenCalled();
  });

  it("allows a safe retry after a storage exception without leaking private details", async () => {
    unsubscribeMock.mockRejectedValueOnce(new Error("private-" + token));
    const post = () => oneClickPost(new Request("https://example.invalid/unsubscribe", {
      method: "POST", body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }),
    }) as never, { params: Promise.resolve({ token }) });
    const retry = await post();
    expectPrivacyHeaders(retry);
    expect(retry.status).toBe(503);
    expect(retry.headers.get("retry-after")).toBe("60");
    const message = await retry.json();
    expect(message.ok).toBe(false);
    expect(JSON.stringify([message, vi.mocked(console.error).mock.calls])).not.toContain(token);
    expect((await post()).status).toBe(200);
  });

  it("accepts charset parameters but does not mutate for a non-exact or oversized form", async () => {
    const wrongBody = await oneClickPost(
      new Request(`http://localhost/api/crm/warm-reconnect/unsubscribe/${token}`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click&extra=true",
      }) as never,
      { params: Promise.resolve({ token }) }
    );
    const charsetType = await oneClickPost(
      new Request(`http://localhost/api/crm/warm-reconnect/unsubscribe/${token}`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8" },
        body: "List-Unsubscribe=One-Click",
      }) as never,
      { params: Promise.resolve({ token }) }
    );
    expect(wrongBody.status).toBe(200);
    const oversized = await oneClickPost(
      new Request(`http://localhost/api/crm/warm-reconnect/unsubscribe/${token}`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "content-length": "1025",
        },
        body: "List-Unsubscribe=One-Click",
      }) as never,
      { params: Promise.resolve({ token }) }
    );
    expect(charsetType.status).toBe(200);
    expect(oversized.status).toBe(200);
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });
});
