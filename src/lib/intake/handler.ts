import { MODEL_CATALOG } from "@/data/models";
import type { ModelPricing } from "@/lib/engine";
import {
  checkIntakeGuard,
  extractClientIp,
  type IntakeGuardDeps,
} from "./guard";
import {
  INTAKE_TIMEOUT_MS,
  invokeIntakeLlm,
  type IntakeLlmCaller,
} from "./llm";
import { IntakeRequestSchema, type IntakeApiResponse } from "./schemas";
import { parseAndValidateIntakeJson } from "./validate";

export interface IntakeHandlerDeps {
  guard?: IntakeGuardDeps;
  llmCaller?: IntakeLlmCaller;
  catalog?: readonly ModelPricing[];
  timeoutMs?: number;
}

export async function handleIntakePost(
  request: Request,
  deps: IntakeHandlerDeps = {},
): Promise<{ status: number; body: IntakeApiResponse }> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return {
      status: 400,
      body: {
        fallback: true,
        reason:
          "Invalid JSON request body. Please use the manual workload form below.",
      },
    };
  }

  const parsedRequest = IntakeRequestSchema.safeParse(rawBody);
  if (!parsedRequest.success) {
    const message =
      parsedRequest.error.issues[0]?.message ??
      "Invalid input description. Please use the manual workload form below.";
    return {
      status: 400,
      body: {
        fallback: true,
        reason: message,
      },
    };
  }

  const clientIp = extractClientIp(request.headers);
  const guardOutcome = await checkIntakeGuard(clientIp, deps.guard);
  if (!guardOutcome.allowed) {
    return {
      status: guardOutcome.status,
      body: {
        fallback: true,
        reason: guardOutcome.reason,
      },
    };
  }

  const llmOutcome = await invokeIntakeLlm(
    parsedRequest.data.prompt,
    deps.llmCaller,
    deps.timeoutMs ?? INTAKE_TIMEOUT_MS,
  );
  if (!llmOutcome.ok) {
    return {
      status: 200,
      body: {
        fallback: true,
        reason: llmOutcome.reason,
      },
    };
  }

  const validated = parseAndValidateIntakeJson(
    llmOutcome.rawText,
    deps.catalog ?? MODEL_CATALOG,
  );
  if (!validated.ok) {
    return {
      status: 200,
      body: {
        fallback: true,
        reason: validated.reason,
      },
    };
  }

  return {
    status: 200,
    body: {
      fallback: false,
      lines: validated.lines,
      modelCatalogEmpty: validated.modelCatalogEmpty,
    },
  };
}
