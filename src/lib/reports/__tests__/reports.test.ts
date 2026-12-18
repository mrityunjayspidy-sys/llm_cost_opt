import { beforeEach, describe, expect, test } from "vitest";
import { optimizeWorkload, type ModelPricing, type WorkloadInput } from "@/lib/engine";
import {
  createReportsRepository,
  getLocalLeadsForTests,
  handleCreateReportPost,
  handleLeadCapturePost,
  resetLocalLeadRateLimitForTests,
  resetLocalReportsStoreForTests,
} from "@/lib/reports";
import { generateMetadata } from "@/app/r/[id]/page";

const TEST_CATALOG: readonly ModelPricing[] = [
  {
    provider: "anthropic",
    modelId: "test-claude-flagship",
    displayName: "Test Claude Flagship",
    tier: "flagship",
    inputPer1M: 15,
    outputPer1M: 75,
    sourceUrl: "https://example.test/anthropic",
    checkedOn: "2026-12-18",
  },
  {
    provider: "google",
    modelId: "test-gemini-mid",
    displayName: "Test Gemini Mid",
    tier: "mid-tier",
    inputPer1M: 1,
    outputPer1M: 4,
    sourceUrl: "https://example.test/google",
    checkedOn: "2026-12-18",
  },
];

const SAMPLE_WORKLOAD: WorkloadInput = {
  lines: [
    {
      id: "line-1",
      label: "Support bot",
      provider: "anthropic",
      modelId: "test-claude-flagship",
      requestsPerMonth: 50_000,
      avgInputTokens: 2_000,
      avgOutputTokens: 500,
      taskType: "chat",
      qualityRequirement: "good enough is fine",
      repeatedPrefixPct: 40,
      waitTolerant24hPct: 0,
    },
  ],
};

describe("reports repository, /api/leads, and /r/[id] metadata", () => {
  beforeEach(() => {
    resetLocalReportsStoreForTests();
    resetLocalLeadRateLimitForTests();
  });

  test("creates public report without PII and generates /r/[id] metadata with Twitter card", async () => {
    const result = optimizeWorkload(SAMPLE_WORKLOAD, TEST_CATALOG);
    const req = new Request("https://costopt.example.com/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "1.2.3.4" },
      body: JSON.stringify({ workload: SAMPLE_WORKLOAD, result }),
    });

    const created = await handleCreateReportPost(req);
    expect(created.status).toBe(201);
    expect(created.body.ok).toBe(true);
    if (!created.body.ok) return;

    const saved = await createReportsRepository().getPublicReport(created.body.id);
    expect(saved).not.toBeNull();
    expect(JSON.stringify(saved)).not.toContain("@");

    const meta = await generateMetadata({
      params: Promise.resolve({ id: created.body.id }),
    });
    expect(String(meta.title)).toContain("Save");
    expect(meta.twitter).toMatchObject({ card: "summary_large_image" });
  });

  test("stores lead PII separately, triggers email with report link, and rate limits", async () => {
    const result = optimizeWorkload(SAMPLE_WORKLOAD, TEST_CATALOG);
    let emailedUrl = "";

    const leadReq = new Request("https://costopt.example.com/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "5.6.7.8" },
      body: JSON.stringify({
        email: "lead@acme.test",
        company: "Acme Corp",
        role: "CTO",
        spendBand: "$5k-$25k/mo",
        workload: SAMPLE_WORKLOAD,
        result,
      }),
    });

    const leadRes = await handleLeadCapturePost(leadReq, {
      sendEmail: async (params) => {
        emailedUrl = params.reportUrl;
        return { sent: true, messageId: "msg_123" };
      },
    });

    expect(leadRes.status).toBe(201);
    expect(leadRes.body.ok).toBe(true);
    if (!leadRes.body.ok) return;

    expect(leadRes.body.reportUrl).toContain("/r/");
    expect(emailedUrl).toBe(leadRes.body.reportUrl);
    expect(leadRes.body.emailSent).toBe(true);

    const storedLeads = getLocalLeadsForTests();
    expect(storedLeads).toHaveLength(1);
    expect(storedLeads[0]?.email).toBe("lead@acme.test");

    const publicReport = await createReportsRepository().getPublicReport(
      leadRes.body.reportId!,
    );
    expect(publicReport).not.toBeNull();
    expect(JSON.stringify(publicReport)).not.toContain("lead@acme.test");
    expect(JSON.stringify(publicReport)).not.toContain("Acme Corp");

    // Rate limit enforcement
    const limitedRes = await handleLeadCapturePost(leadReq, {
      limitIp: async () => ({ success: false }),
    });
    expect(limitedRes.status).toBe(429);
  });
});
