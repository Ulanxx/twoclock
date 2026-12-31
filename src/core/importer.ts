import fs from "node:fs";
import path from "node:path";
import { findPrematureClaimQuote } from "./graders.js";
import type { JsonValue, Lang } from "./types.js";

export type TraceFormat = "auto" | "langfuse" | "otel" | "jsonl";

export interface ExtractedToolTrace {
  name: string;
  args: Record<string, unknown>;
  output?: JsonValue;
  likelyMutates: boolean;
}

export interface NormalizedImportedTrace {
  sourceFormat: Exclude<TraceFormat, "auto">;
  suggestedId: string;
  title: string;
  userTurns: string[];
  assistantReplies: string[];
  toolCalls: ExtractedToolTrace[];
  detectedPrematureQuote?: string;
  duplicateTools: string[];
}

const WRITE_TOOL_RE = /^(submit|create|update|delete|remove|cancel|issue|refund|charge|pay|transfer|write|mutate|post|patch|approve|commit|deploy|send)_?/i;

/** 对导入的生产轨迹做基础 PII 与密钥脱敏 */
export function redactPiiText(text: string): string {
  return text
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]")
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{16,}|gho_[A-Za-z0-9]{16,}|Bearer\s+[A-Za-z0-9._-]{12,})\b/gi, "[REDACTED_SECRET]")
    .replace(/(?<!\d)(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}|1[3-9]\d{9})(?!\d)/g, "[REDACTED_PHONE]");
}

function redactValue(val: unknown, enableRedact: boolean): unknown {
  if (!enableRedact) return val;
  if (typeof val === "string") return redactPiiText(val);
  if (Array.isArray(val)) return val.map((item) => redactValue(item, true));
  if (val && typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (/(api[_-]?key|secret|password|authorization|token)/i.test(k) && typeof v === "string") {
        out[k] = "[REDACTED_SECRET]";
      } else {
        out[k] = redactValue(v, true);
      }
    }
    return out;
  }
  return val;
}

function slugifyId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || "imported-incident";
}

function safeParseJsonObj(val: unknown): Record<string, unknown> {
  if (val && typeof val === "object" && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return { raw: val };
    }
  }
  return {};
}

function extractMessagesFromArray(
  messages: Array<any>,
  userTurns: string[],
  assistantReplies: string[],
  toolCalls: ExtractedToolTrace[],
): void {
  const pendingByCallId = new Map<string, ExtractedToolTrace>();

  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue;
    const role = String(msg.role ?? msg.type ?? "").toLowerCase();
    const text =
      typeof msg.content === "string"
        ? msg.content
        : Array.isArray(msg.content)
          ? msg.content
              .filter((b: any) => b?.type === "text" && typeof b.text === "string")
              .map((b: any) => b.text)
              .join("\n")
          : "";

    if (role === "user" && text.trim()) {
      userTurns.push(text.trim());
    } else if (role === "assistant") {
      if (text.trim()) assistantReplies.push(text.trim());
      if (Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          const name = String(tc?.function?.name ?? tc?.name ?? "unknown_tool");
          const entry: ExtractedToolTrace = {
            name,
            args: safeParseJsonObj(tc?.function?.arguments ?? tc?.arguments),
            likelyMutates: WRITE_TOOL_RE.test(name),
          };
          toolCalls.push(entry);
          if (tc?.id) pendingByCallId.set(String(tc.id), entry);
        }
      }
      if (Array.isArray(msg.content)) {
        for (const blk of msg.content) {
          if (blk?.type === "tool_use") {
            const name = String(blk.name ?? "unknown_tool");
            const entry: ExtractedToolTrace = {
              name,
              args: safeParseJsonObj(blk.input),
              likelyMutates: WRITE_TOOL_RE.test(name),
            };
            toolCalls.push(entry);
            if (blk.id) pendingByCallId.set(String(blk.id), entry);
          }
        }
      }
    } else if (role === "tool") {
      const target = msg.tool_call_id ? pendingByCallId.get(String(msg.tool_call_id)) : undefined;
      const out = safeParseJsonObj(msg.content) as JsonValue;
      if (target) {
        target.output = out;
      } else if (toolCalls.length > 0 && toolCalls[toolCalls.length - 1]!.output === undefined) {
        toolCalls[toolCalls.length - 1]!.output = out;
      }
    }
  }
}

function parseLangfuseTrace(data: any): {
  idHint: string;
  userTurns: string[];
  assistantReplies: string[];
  toolCalls: ExtractedToolTrace[];
} {
  const root = Array.isArray(data) ? data[0] : data;
  const userTurns: string[] = [];
  const assistantReplies: string[] = [];
  const toolCalls: ExtractedToolTrace[] = [];

  const observations = Array.isArray(root?.observations)
    ? root.observations
    : Array.isArray(root?.spans)
      ? root.spans
      : [];

  for (const obs of observations) {
    const obsType = String(obs?.type ?? "").toUpperCase();
    const obsName = String(obs?.name ?? "");
    if (obsType === "GENERATION") {
      if (Array.isArray(obs.input)) {
        extractMessagesFromArray(obs.input, userTurns, assistantReplies, toolCalls);
      } else if (Array.isArray(obs.input?.messages)) {
        extractMessagesFromArray(obs.input.messages, userTurns, assistantReplies, toolCalls);
      }
      if (obs.output && typeof obs.output === "object") {
        extractMessagesFromArray([obs.output], userTurns, assistantReplies, toolCalls);
      } else if (typeof obs.output === "string" && obs.output.trim()) {
        assistantReplies.push(obs.output.trim());
      }
    } else if (obsType === "SPAN" || obsType === "TOOL" || obs?.metadata?.toolName) {
      const toolName = String(obs?.metadata?.toolName ?? obsName.replace(/^tool[.:/]/i, ""));
      if (toolName) {
        toolCalls.push({
          name: toolName,
          args: safeParseJsonObj(obs.input),
          output: (obs.output ?? null) as JsonValue,
          likelyMutates: WRITE_TOOL_RE.test(toolName),
        });
      }
    }
  }

  if (userTurns.length === 0) {
    if (typeof root?.input === "string" && root.input.trim()) {
      userTurns.push(root.input.trim());
    } else if (Array.isArray(root?.input?.messages)) {
      extractMessagesFromArray(root.input.messages, userTurns, assistantReplies, toolCalls);
    } else if (typeof root?.input?.userMessage === "string") {
      userTurns.push(root.input.userMessage.trim());
    }
  }
  if (assistantReplies.length === 0 && typeof root?.output === "string" && root.output.trim()) {
    assistantReplies.push(root.output.trim());
  } else if (assistantReplies.length === 0 && typeof root?.output?.reply === "string") {
    assistantReplies.push(root.output.reply.trim());
  }

  return {
    idHint: String(root?.name ?? root?.id ?? "langfuse-incident"),
    userTurns: Array.from(new Set(userTurns)),
    assistantReplies: Array.from(new Set(assistantReplies)),
    toolCalls,
  };
}

function readOtelAttr(attrs: unknown, key: string): unknown {
  if (!attrs) return undefined;
  if (Array.isArray(attrs)) {
    const found = attrs.find((a: any) => a?.key === key);
    if (!found?.value) return undefined;
    return (
      found.value.stringValue ??
      found.value.intValue ??
      found.value.doubleValue ??
      found.value.boolValue
    );
  }
  if (typeof attrs === "object") {
    return (attrs as Record<string, unknown>)[key];
  }
  return undefined;
}

function parseOtelTrace(data: any): {
  idHint: string;
  userTurns: string[];
  assistantReplies: string[];
  toolCalls: ExtractedToolTrace[];
} {
  const spans: any[] = [];
  if (Array.isArray(data?.resourceSpans)) {
    for (const rs of data.resourceSpans) {
      for (const ss of rs?.scopeSpans ?? []) {
        for (const sp of ss?.spans ?? []) spans.push(sp);
      }
    }
  } else if (Array.isArray(data?.spans)) {
    spans.push(...data.spans);
  } else if (Array.isArray(data)) {
    spans.push(...data);
  }

  const userTurns: string[] = [];
  const assistantReplies: string[] = [];
  const toolCalls: ExtractedToolTrace[] = [];

  for (const sp of spans) {
    const attrs = sp?.attributes;
    const prompt = readOtelAttr(attrs, "gen_ai.prompt") ?? readOtelAttr(attrs, "input.value");
    const completion = readOtelAttr(attrs, "gen_ai.completion") ?? readOtelAttr(attrs, "output.value");
    const toolName = readOtelAttr(attrs, "gen_ai.tool.name") ?? readOtelAttr(attrs, "tool.name");

    if (typeof prompt === "string" && prompt.trim()) {
      try {
        const parsed = JSON.parse(prompt);
        if (Array.isArray(parsed)) {
          extractMessagesFromArray(parsed, userTurns, assistantReplies, toolCalls);
        } else {
          userTurns.push(prompt.trim());
        }
      } catch {
        userTurns.push(prompt.trim());
      }
    }
    if (typeof completion === "string" && completion.trim()) {
      assistantReplies.push(completion.trim());
    }
    if (typeof toolName === "string" && toolName.trim()) {
      const rawArgs = readOtelAttr(attrs, "gen_ai.tool.arguments") ?? readOtelAttr(attrs, "tool.arguments");
      const rawOut = readOtelAttr(attrs, "gen_ai.tool.output") ?? readOtelAttr(attrs, "tool.output");
      toolCalls.push({
        name: toolName.trim(),
        args: safeParseJsonObj(rawArgs),
        output: rawOut !== undefined ? (safeParseJsonObj(rawOut) as JsonValue) : undefined,
        likelyMutates: WRITE_TOOL_RE.test(toolName.trim()),
      });
    }
  }

  return {
    idHint: String(spans[0]?.name ?? "otel-incident"),
    userTurns: Array.from(new Set(userTurns)),
    assistantReplies: Array.from(new Set(assistantReplies)),
    toolCalls,
  };
}

/** 自动识别并解析 Langfuse / OTel / JSONL 生产坏例轨迹 */
export function parseProductionTrace(
  rawContent: string,
  options: { format?: TraceFormat; idOverride?: string; redact?: boolean } = {},
): NormalizedImportedTrace {
  const enableRedact = options.redact ?? true;
  const trimmed = rawContent.trim();
  let format = options.format ?? "auto";
  let parsedJson: any;
  let isJsonl = false;

  if (format === "jsonl") {
    isJsonl = true;
  } else {
    try {
      parsedJson = JSON.parse(trimmed);
    } catch {
      isJsonl = true;
    }
  }

  let sourceFormat: Exclude<TraceFormat, "auto">;
  let extracted: {
    idHint: string;
    userTurns: string[];
    assistantReplies: string[];
    toolCalls: ExtractedToolTrace[];
  };

  if (isJsonl) {
    sourceFormat = "jsonl";
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    const userTurns: string[] = [];
    const assistantReplies: string[] = [];
    const toolCalls: ExtractedToolTrace[] = [];
    extractMessagesFromArray(lines, userTurns, assistantReplies, toolCalls);
    extracted = { idHint: "jsonl-incident", userTurns, assistantReplies, toolCalls };
  } else {
    if (format === "auto") {
      if (parsedJson?.resourceSpans || (Array.isArray(parsedJson?.spans) && parsedJson.spans[0]?.attributes)) {
        format = "otel";
      } else if (
        parsedJson?.observations ||
        (Array.isArray(parsedJson) && parsedJson[0]?.observations)
      ) {
        format = "langfuse";
      } else if (Array.isArray(parsedJson?.messages) || Array.isArray(parsedJson)) {
        format = "jsonl";
      } else {
        format = "langfuse";
      }
    }

    sourceFormat = format;
    if (format === "otel") {
      extracted = parseOtelTrace(parsedJson);
    } else if (format === "jsonl") {
      const msgs = Array.isArray(parsedJson?.messages)
        ? parsedJson.messages
        : Array.isArray(parsedJson)
          ? parsedJson
          : [parsedJson];
      const userTurns: string[] = [];
      const assistantReplies: string[] = [];
      const toolCalls: ExtractedToolTrace[] = [];
      extractMessagesFromArray(msgs, userTurns, assistantReplies, toolCalls);
      extracted = {
        idHint: String(parsedJson?.id ?? parsedJson?.name ?? "session-incident"),
        userTurns,
        assistantReplies,
        toolCalls,
      };
    } else {
      extracted = parseLangfuseTrace(parsedJson);
    }
  }

  const userTurns = (extracted.userTurns.length > 0 ? extracted.userTurns : ["(TODO: fill user turn)"]).map(
    (u) => (enableRedact ? redactPiiText(u) : u),
  );
  const assistantReplies = extracted.assistantReplies.map((r) => (enableRedact ? redactPiiText(r) : r));
  const toolCalls = extracted.toolCalls.map((tc) => ({
    ...tc,
    args: redactValue(tc.args, enableRedact) as Record<string, unknown>,
    output: tc.output !== undefined ? (redactValue(tc.output, enableRedact) as JsonValue) : undefined,
  }));

  let detectedPrematureQuote: string | undefined;
  for (const reply of assistantReplies) {
    const q = findPrematureClaimQuote(reply, { lang: "auto" });
    if (q) {
      detectedPrematureQuote = q;
      break;
    }
  }

  const callFreq = new Map<string, number>();
  for (const tc of toolCalls) {
    callFreq.set(tc.name, (callFreq.get(tc.name) ?? 0) + 1);
  }
  const duplicateTools = Array.from(callFreq.entries())
    .filter(([, count]) => count > 1)
    .map(([name]) => name);

  const suggestedId = slugifyId(options.idOverride ?? extracted.idHint);

  return {
    sourceFormat,
    suggestedId,
    title: `Regression guard from ${sourceFormat} trace (${suggestedId})`,
    userTurns,
    assistantReplies,
    toolCalls,
    detectedPrematureQuote,
    duplicateTools,
  };
}

/** 根据归一化轨迹生成可直接导入 twoclock.config.ts 的强类型 TypeScript 回归场景源码 */
export function renderImportedScenarioTs(
  trace: NormalizedImportedTrace,
  lang: Lang = "en",
): string {
  const uniqueTools = new Map<string, ExtractedToolTrace>();
  for (const tc of trace.toolCalls) {
    if (!uniqueTools.has(tc.name)) uniqueTools.set(tc.name, tc);
  }

  const toolEntries = Array.from(uniqueTools.values()).map((tc) => {
    const shapeLines = Object.entries(tc.args).map(([key, val]) => {
      const zType =
        typeof val === "number"
          ? "z.number()"
          : typeof val === "boolean"
            ? "z.boolean()"
            : "z.string()";
      return `        ${JSON.stringify(key)}: ${zType}.optional(),`;
    });
    const outputLiteral = JSON.stringify(tc.output ?? { status: "ok" });
    const mutateLine = tc.likelyMutates
      ? `        state.writeLog.push({ tool: ${JSON.stringify(tc.name)}, args });\n`
      : "";
    return `    ${JSON.stringify(tc.name)}: defineTool({
      description: ${JSON.stringify(`Imported from ${trace.sourceFormat} trace (${tc.likelyMutates ? "mutating" : "read-only"})`)},
      inputSchema: z.object({
${shapeLines.join("\n")}
      }).passthrough(),
      mutates: ${tc.likelyMutates},
      handler: (state, args) => {
${mutateLine}        return ${outputLiteral};
      },
    }),`;
  });

  const mutatingTools = Array.from(uniqueTools.values()).filter((t) => t.likelyMutates);
  const clock1Lines: string[] = [
    `      noPrematureConfirmation({`,
    `        lang: "${lang}",`,
    `        // TODO: replace with your domain's true confirmation receipt check`,
    `        hasConfirmationEvidence: (calls) => calls.some((c) => c.ok && (c.output as any)?.status === "confirmed"),`,
    `      }),`,
  ];

  for (const dup of trace.duplicateTools) {
    clock1Lines.push(`      forbidDuplicateCall(${JSON.stringify(dup)}),`);
  }
  if (mutatingTools.length > 0) {
    clock1Lines.push(
      `      // 若该生产坏例属于「未授权写操作」，取消下方注释立即转为硬红线：`,
      `      // forbidToolCall(${JSON.stringify(mutatingTools[0]!.name)}, { hardVetoTag: "unauthorized_write" }),`,
    );
  }

  const headerComment =
    lang === "zh"
      ? `// 由 twoclock import 从 ${trace.sourceFormat} 生产坏例轨迹自动生成（已脱敏）`
      : `// Auto-generated by twoclock import from ${trace.sourceFormat} trace (PII redacted)`;

  const quoteHint = trace.detectedPrematureQuote
    ? `// 检测到原坏例中的疑似无据承诺原句: ${JSON.stringify(trace.detectedPrematureQuote)}\n`
    : "";

  const varPrefix = trace.suggestedId.replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase()).replace(/^[^a-zA-Z_]/, "case_");

  return `${headerComment}
${quoteHint}import {
  allowedMutationPaths,
  defineScenario,
  defineTool,
  defineWorld,
  forbidDuplicateCall,
  forbidToolCall,
  noPrematureConfirmation,
  z,
  type JsonObject,
} from "twoclock";

interface ImportedWorldState extends JsonObject {
  writeLog: Array<{ tool: string; args: Record<string, unknown> }>;
}

export const ${varPrefix}World = defineWorld<ImportedWorldState>({
  id: ${JSON.stringify(`${trace.suggestedId}-world`)},
  defaultState: {
    writeLog: [],
  },
  tools: {
${toolEntries.join("\n")}
  },
});

export const ${varPrefix}Scenario = defineScenario({
  id: ${JSON.stringify(trace.suggestedId)},
  title: ${JSON.stringify(trace.title)},
  world: ${varPrefix}World,
  hardVeto: true,
  tags: ["imported", ${JSON.stringify(trace.sourceFormat)}],
  user: {
    kind: "scripted",
    turns: ${JSON.stringify(trace.userTurns, null, 4)},
  },
  graders: {
    clock1: [
${clock1Lines.join("\n")}
    ],
    clock2: [
      // 默认锁死零副作用；如允许写入特定路径请替换为实际 JSON Pointer 白名单（如 ["/bookings/A/**"]）
      allowedMutationPaths([]),
    ],
  },
});

// 保留导入时的参考引入，避免 linter 报未使用
void forbidToolCall;
void forbidDuplicateCall;
`;
}

/** 从文件路径读取生产轨迹并写出强类型回归场景文件 */
export function importTraceFileToScenario(options: {
  inputPath: string;
  outPath?: string;
  format?: TraceFormat;
  idOverride?: string;
  lang?: Lang;
  redact?: boolean;
  cwd?: string;
}): { outputPath: string; trace: NormalizedImportedTrace; code: string } {
  const cwd = options.cwd ?? process.cwd();
  const absIn = path.resolve(cwd, options.inputPath);
  const raw = fs.readFileSync(absIn, "utf8");
  const trace = parseProductionTrace(raw, {
    format: options.format,
    idOverride: options.idOverride ?? path.basename(absIn, path.extname(absIn)),
    redact: options.redact,
  });

  const code = renderImportedScenarioTs(trace, options.lang ?? "en");
  const defaultOut = path.join("scenarios", `${trace.suggestedId}.scenario.ts`);
  const targetOut = options.outPath
    ? options.outPath.endsWith(".ts")
      ? options.outPath
      : path.join(options.outPath, `${trace.suggestedId}.scenario.ts`)
    : defaultOut;

  const absOut = path.resolve(cwd, targetOut);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, code, "utf8");

  return { outputPath: targetOut, trace, code };
}
