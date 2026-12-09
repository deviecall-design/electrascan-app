import {
  convertToModelMessages,
  isStepCount,
  streamText,
  tool,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { ASSISTANT_MAX_OUTPUT_TOKENS, ASSISTANT_MAX_STEPS } from "../../api/_lib/assistantMode.js";
import { createFixedTextModel, createMockAssistantModel } from "./mockModel";
import { ASSISTANT_INSTRUCTIONS, COMPLIANCE_REPLY, isComplianceQuestion } from "./prompt";
import { getQuote, getRate, getScope, getTakeoff, getVariation } from "./tools";
import type { AssistantCorpus } from "./types";

function latestUserText(messages: UIMessage[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== "user") continue;
    return message.parts
      .filter(part => part.type === "text")
      .map(part => part.text)
      .join(" ")
      .trim();
  }
  return "";
}

export function createAssistantTools(corpus: AssistantCorpus, jobRef: string | null) {
  return {
    getTakeoff: tool({
      description: "Count billable symbols on the current job's latest takeoff. Optional symbol group (gpo, downlight, data, smoke, switchboard) and level or room. Read-only. This workspace and job only.",
      inputSchema: z.object({
        symbol: z.string().optional().describe("Symbol group such as gpo"),
        level: z.string().optional().describe("Level or room, such as Level 2"),
      }),
      execute: async input => getTakeoff(corpus, jobRef, input),
    }),
    getQuote: tool({
      description: "Read the current job's contract total. Approved and sent quotes return the frozen saved total, never a live recompute from takeoff lines.",
      inputSchema: z.object({}),
      execute: async () => getQuote(corpus, jobRef),
    }),
    getScope: tool({
      description: "Read the saved quote scope, inclusions, and exclusions for the current job. Use this for questions such as whether the NBN lead-in is in scope.",
      inputSchema: z.object({
        topic: z.string().optional().describe("The item or trade the electrician asked about"),
      }),
      execute: async input => getScope(corpus, jobRef, input),
    }),
    getVariation: tool({
      description: "Read what changed in a variation on the current job, from the saved scan revisions. Read-only.",
      inputSchema: z.object({
        label: z.string().optional().describe("Variation number or name, such as 1"),
      }),
      execute: async input => getVariation(corpus, jobRef, input),
    }),
    getRate: tool({
      description: "Look up a sell rate in this workspace's rate library, such as a double GPO. Does not search other workspaces.",
      inputSchema: z.object({
        query: z.string().describe("The fitting, such as double GPO"),
      }),
      execute: async input => getRate(corpus, input),
    }),
  };
}

export async function runAssistant(options: {
  mode: "mock" | "live";
  modelId: string;
  messages: UIMessage[];
  corpus: AssistantCorpus;
  jobRef: string | null;
}) {
  const question = latestUserText(options.messages);
  if (isComplianceQuestion(question)) {
    return streamText({
      model: createFixedTextModel(COMPLIANCE_REPLY),
      prompt: question,
    });
  }
  return streamText({
    model: options.mode === "live" ? options.modelId : createMockAssistantModel(),
    instructions: ASSISTANT_INSTRUCTIONS,
    messages: await convertToModelMessages(options.messages),
    tools: createAssistantTools(options.corpus, options.jobRef),
    stopWhen: isStepCount(ASSISTANT_MAX_STEPS),
    maxOutputTokens: ASSISTANT_MAX_OUTPUT_TOKENS,
    prepareStep: options.mode === "live"
      ? ({ stepNumber }) => ({ toolChoice: stepNumber === 0 ? "required" as const : "auto" as const })
      : undefined,
  });
}
