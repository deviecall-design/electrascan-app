/**
 * Deterministic stand-in for the gateway model.
 * It only speaks tool results. Missing facts become the don't-know sentence.
 * No quantities or prices are added that the tools did not return.
 */

import type { LanguageModelV4Prompt, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { COMPLIANCE_REPLY, DONT_KNOW, isComplianceQuestion } from "./prompt";
import type { AssistantToolResult } from "./types";

export type AssistantIntent = "takeoff" | "scope" | "contract" | "variation" | "rate";

const USAGE = {
  inputTokens: { total: 12, noCache: 12, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 24, text: 24, reasoning: undefined },
};

export function intentsForQuestion(text: string): AssistantIntent[] {
  if (isComplianceQuestion(text)) return [];
  const hits: AssistantIntent[] = [];
  if (/\bhow many\b|\bcount\b|\bnumber of\b/i.test(text)) hits.push("takeoff");
  if (/\b(in scope|excluded|exclusion|included|inclusion|nbn)\b/i.test(text)) hits.push("scope");
  if (/\b(contract total|approved total|approved contract|quote total)\b/i.test(text)) hits.push("contract");
  if (/\bvariation\b/i.test(text)) hits.push("variation");
  if (/\b(rate|charge|price for)\b/i.test(text) && !/\bcontract\b/i.test(text)) hits.push("rate");
  return hits;
}

export function takeoffInput(text: string): { symbol?: string; level?: string } {
  const level = text.match(/\b(?:level|lvl|floor)\s*(\d+)\b/i);
  const symbol = /downlight/i.test(text) ? "downlight"
    : /smoke/i.test(text) ? "smoke"
    : /data|cat\s*6/i.test(text) ? "data"
    : /\bgpos?\b|power point|outlet/i.test(text) ? "gpo"
    : /switchboard/i.test(text) ? "switchboard"
    : undefined;
  return {
    ...(symbol ? { symbol } : {}),
    ...(level ? { level: `Level ${level[1]}` } : {}),
  };
}

export function scopeTopic(text: string): string {
  const match = text.match(/\b(?:is|are)\s+(?:the\s+|a\s+)?(.+?)\s+in scope\b/i);
  return (match ? match[1] : text).replace(/\?/g, "").trim();
}

export function variationInput(text: string): { label?: string } {
  const match = text.match(/\bvariation\s+([a-z0-9][\w-]*)/i);
  return match ? { label: match[1] } : {};
}

export function rateInput(text: string): { query: string } {
  const match = text.match(/\brate for\s+(?:a\s+|an\s+)?(.+?)\??$/i);
  const query = (match ? match[1] : text).replace(/\?/g, "").trim();
  return { query };
}

function toolCall(name: string, input: object) {
  return {
    type: "tool-call" as const,
    toolCallId: `call_${name}`,
    toolName: name,
    input: JSON.stringify(input),
  };
}

export function toolCallsForQuestion(text: string) {
  return intentsForQuestion(text).map(intent => {
    if (intent === "takeoff") return toolCall("getTakeoff", takeoffInput(text));
    if (intent === "scope") return toolCall("getScope", { topic: scopeTopic(text) });
    if (intent === "contract") return toolCall("getQuote", {});
    if (intent === "variation") return toolCall("getVariation", variationInput(text));
    return toolCall("getRate", rateInput(text));
  });
}

function userText(prompt: LanguageModelV4Prompt): string {
  const texts: string[] = [];
  for (const message of prompt) {
    if (message.role !== "user" || !Array.isArray(message.content)) continue;
    const text = message.content.filter(part => part.type === "text").map(part => part.text).join(" ").trim();
    if (text) texts.push(text);
  }
  return texts[texts.length - 1] || "";
}

function payloads(prompt: LanguageModelV4Prompt): AssistantToolResult[] {
  const results: AssistantToolResult[] = [];
  for (const message of prompt) {
    if (!Array.isArray(message.content)) continue;
    for (const part of message.content) {
      if (part.type !== "tool-result") continue;
      const output = part.output;
      const value = output && typeof output === "object" && "value" in output ? output.value : output;
      if (!value || typeof value !== "object") continue;
      const record = value as Partial<AssistantToolResult>;
      if (typeof record.found === "boolean") results.push(record as AssistantToolResult);
    }
  }
  return results;
}

export function answerFromTools(results: AssistantToolResult[]): string {
  const useful = results.filter(result => result.found && result.summary);
  if (useful.length === 0) return DONT_KNOW;
  return useful.map(result => {
    const cite = result.source?.label;
    if (cite && !result.summary.includes(cite)) return `${result.summary} ${cite}`;
    return result.summary;
  }).join("\n\n");
}

export function decide(prompt: LanguageModelV4Prompt): { kind: "text"; text: string } | { kind: "tools"; calls: ReturnType<typeof toolCallsForQuestion> } {
  const question = userText(prompt);
  const seen = payloads(prompt);
  if (seen.length > 0) return { kind: "text", text: answerFromTools(seen) };
  if (isComplianceQuestion(question)) return { kind: "text", text: COMPLIANCE_REPLY };
  const calls = toolCallsForQuestion(question);
  if (calls.length === 0) return { kind: "text", text: DONT_KNOW };
  return { kind: "tools", calls };
}

function finish(unified: "stop" | "tool-calls") {
  return {
    type: "finish" as const,
    finishReason: { unified, raw: undefined },
    usage: USAGE,
  };
}

export function createFixedTextModel(text: string) {
  return new MockLanguageModelV4({
    provider: "electrascan",
    modelId: "assistant-fixed",
    doGenerate: async () => ({
      content: [{ type: "text" as const, text }],
      finishReason: { unified: "stop" as const, raw: undefined },
      usage: USAGE,
      warnings: [],
    }),
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start" as const, id: "text-1" },
          { type: "text-delta" as const, id: "text-1", delta: text },
          { type: "text-end" as const, id: "text-1" },
          finish("stop"),
        ],
        initialDelayInMs: null,
        chunkDelayInMs: null,
      }),
    }),
  });
}

export function createMockAssistantModel() {
  const instant = process.env.VITEST === "true" || process.env.NODE_ENV === "test";
  return new MockLanguageModelV4({
    provider: "electrascan",
    modelId: "assistant-mock",
    doGenerate: async options => {
      const decision = decide(options.prompt);
      return {
        content: decision.kind === "text"
          ? [{ type: "text" as const, text: decision.text }]
          : decision.calls,
        finishReason: { unified: decision.kind === "text" ? "stop" as const : "tool-calls" as const, raw: undefined },
        usage: USAGE,
        warnings: [],
      };
    },
    doStream: async options => {
      const decision = decide(options.prompt);
      const chunks: LanguageModelV4StreamPart[] = decision.kind === "tools"
        ? [...decision.calls, finish("tool-calls")]
        : [
            { type: "text-start", id: "text-1" },
            ...decision.text.split(/(\s+)/).filter(Boolean).map(delta => ({ type: "text-delta" as const, id: "text-1", delta })),
            { type: "text-end", id: "text-1" },
            finish("stop"),
          ];
      return {
        stream: simulateReadableStream({
          chunks,
          initialDelayInMs: instant ? null : 0,
          chunkDelayInMs: instant ? null : 0,
        }),
      };
    },
  });
}
