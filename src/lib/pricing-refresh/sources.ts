import type { Provider } from "@/lib/engine";
import type { ProviderSource } from "./schemas";

const HEADING_TO_PROVIDERS: ReadonlyArray<{
  pattern: RegExp;
  provider: Provider;
}> = [
  { pattern: /^openai$/i, provider: "openai" },
  { pattern: /^anthropic$/i, provider: "anthropic" },
  { pattern: /^(google\s*gemini|google|gemini)$/i, provider: "google" },
  { pattern: /^mistral$/i, provider: "mistral" },
  { pattern: /^deepseek$/i, provider: "deepseek" },
  { pattern: /^groq$/i, provider: "groq" },
  { pattern: /^together$/i, provider: "together" },
];

const URL_REGEX = /https?:\/\/[^\s)>\]]+/g;

function matchHeadingProviders(heading: string): Provider[] {
  const clean = heading.trim();
  const matched: Provider[] = [];

  for (const rule of HEADING_TO_PROVIDERS) {
    if (rule.pattern.test(clean)) {
      matched.push(rule.provider);
    }
  }
  if (matched.length > 0) {
    return matched;
  }

  // Handle combined headings like "Hosted Open-Weight (Groq / Together)"
  if (/groq/i.test(clean)) {
    matched.push("groq");
  }
  if (/together/i.test(clean)) {
    matched.push("together");
  }
  return matched;
}

function inferProviderForUrl(
  url: string,
  sectionProviders: readonly Provider[],
): Provider | undefined {
  const lower = url.toLowerCase();
  if (lower.includes("groq.com")) return "groq";
  if (lower.includes("together.ai")) return "together";
  if (lower.includes("openai.com")) return "openai";
  if (lower.includes("anthropic.com")) return "anthropic";
  if (lower.includes("ai.google.dev")) return "google";
  if (lower.includes("mistral.ai")) return "mistral";
  if (lower.includes("deepseek.com")) return "deepseek";
  return sectionProviders[0];
}

/**
 * Parses `PRICING_SOURCES.md` sections (`## <Provider>`) and extracts unique
 * official pricing URLs per provider. Never invents URLs for empty sections.
 */
export function parsePricingSourcesMarkdown(
  markdown: string,
): ProviderSource[] {
  const lines = markdown.split(/\r?\n/);
  const byProvider = new Map<
    Provider,
    { sectionTitle: string; urls: Set<string> }
  >();

  let currentHeading = "";
  let currentProviders: Provider[] = [];

  for (const line of lines) {
    const headingMatch = /^##\s+(.+)$/.exec(line.trim());
    if (headingMatch) {
      currentHeading = headingMatch[1]?.trim() ?? "";
      currentProviders = matchHeadingProviders(currentHeading);
      for (const provider of currentProviders) {
        if (!byProvider.has(provider)) {
          byProvider.set(provider, {
            sectionTitle: currentHeading,
            urls: new Set<string>(),
          });
        }
      }
      continue;
    }

    if (currentProviders.length === 0) {
      continue;
    }

    const foundUrls = line.match(URL_REGEX) ?? [];
    for (const rawUrl of foundUrls) {
      const cleanedUrl = rawUrl.replace(/[.,;]+$/, "");
      const targetProvider = inferProviderForUrl(cleanedUrl, currentProviders);
      if (!targetProvider) {
        continue;
      }
      const bucket = byProvider.get(targetProvider) ?? {
        sectionTitle: currentHeading,
        urls: new Set<string>(),
      };
      bucket.urls.add(cleanedUrl);
      byProvider.set(targetProvider, bucket);
    }
  }

  return Array.from(byProvider.entries()).map(([provider, info]) => ({
    provider,
    sectionTitle: info.sectionTitle,
    urls: Array.from(info.urls),
  }));
}
