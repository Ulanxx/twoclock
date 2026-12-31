import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import readline from "node:readline";
import type {
  AgentSession,
  JsonValue,
  TargetAdapter,
  TargetDescriptor,
  ToolDefinition,
  ToolInvokeResult,
  ToolOverride,
  ToolRuntime,
} from "../core/types.js";
import { createAnthropicAdapter } from "./anthropic.js";
import { createOpenAiCompatAdapter } from "./openai-compat.js";
import { loadPromptOrSkillFile } from "./skill-loader.js";

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id?: number;
  result?: any;
  error?: { code: number; message: string; data?: unknown };
}

/** 零依赖标准 stdio JSON-RPC 2.0 MCP 客户端 */
export class McpStdioClient {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (val: any) => void; reject: (err: Error) => void }
  >();
  private stderrBuf = "";

  constructor(
    private readonly options: {
      command: string;
      args?: string[];
      cwd?: string;
      env?: Record<string, string>;
      timeoutMs?: number;
    },
  ) {}

  async connect(): Promise<void> {
    if (this.proc) return;
    const proc = spawn(this.options.command, this.options.args ?? [], {
      cwd: this.options.cwd ?? process.cwd(),
      env: { ...process.env, ...(this.options.env ?? {}) },
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.proc = proc;

    const rl = readline.createInterface({ input: proc.stdout });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed) as JsonRpcResponse;
        if (typeof msg.id === "number" && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(`MCP error ${msg.error.code}: ${msg.error.message}`));
          } else {
            entry.resolve(msg.result);
          }
        }
      } catch {
        // 忽略非 JSON-RPC 的 stdout 日志行
      }
    });

    proc.stderr.on("data", (chunk) => {
      this.stderrBuf += String(chunk);
      if (this.stderrBuf.length > 4000) {
        this.stderrBuf = this.stderrBuf.slice(-4000);
      }
    });

    proc.on("exit", (code) => {
      const err = new Error(
        `MCP server exited (code=${code ?? "signal"}). ${this.stderrBuf.trim()}`.trim(),
      );
      for (const [, p] of this.pending) {
        p.reject(err);
      }
      this.pending.clear();
      this.proc = null;
    });

    await this.request("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "twoclock", version: "0.2.0" },
    });
    this.notify("notifications/initialized", {});
  }

  private notify(method: string, params?: Record<string, unknown>): void {
    if (!this.proc) return;
    this.proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  }

  private request<T = any>(method: string, params?: Record<string, unknown>): Promise<T> {
    if (!this.proc) {
      return Promise.reject(new Error("MCP client is not connected."));
    }
    const id = this.nextId++;
    const timeoutMs = this.options.timeoutMs ?? 15_000;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`MCP request "${method}" timed out after ${timeoutMs}ms.`));
        }
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });

      this.proc!.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  async listTools(): Promise<ToolDefinition[]> {
    const res = await this.request<{ tools?: Array<any> }>("tools/list", {});
    return (res?.tools ?? []).map((t) => ({
      name: String(t.name),
      description: String(t.description ?? ""),
      parameters: (t.inputSchema && typeof t.inputSchema === "object"
        ? t.inputSchema
        : { type: "object", properties: {} }) as Record<string, unknown>,
    }));
  }

  async callTool(name: string, args: unknown): Promise<{ ok: boolean; output?: JsonValue; errorMessage?: string }> {
    try {
      const res = await this.request<any>("tools/call", {
        name,
        arguments: (args && typeof args === "object" ? args : {}) as Record<string, unknown>,
      });
      if (res?.isError) {
        const text = extractMcpContentText(res?.content);
        return { ok: false, errorMessage: text || "MCP tool returned isError=true." };
      }
      if (res?.structuredContent !== undefined) {
        return { ok: true, output: res.structuredContent as JsonValue };
      }
      const text = extractMcpContentText(res?.content);
      try {
        return { ok: true, output: JSON.parse(text) as JsonValue };
      } catch {
        return { ok: true, output: { text } };
      }
    } catch (err) {
      return {
        ok: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async close(): Promise<void> {
    if (!this.proc) return;
    const proc = this.proc;
    this.proc = null;
    try {
      proc.stdin.end();
      proc.kill("SIGTERM");
    } catch {
      // 进程已退出
    }
  }
}

function extractMcpContentText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .filter((c: any) => c && c.type === "text" && typeof c.text === "string")
    .map((c: any) => c.text)
    .join("\n");
}

export interface McpAdapterOptions {
  id: string;
  /** 启动 stdio MCP Server 的命令 */
  command: string;
  args?: string[];
  env?: Record<string, string>;
  /** 驱动 MCP 工具调用的模型配置 */
  llm: {
    kind: "openai-compat" | "anthropic";
    model: string;
    baseUrl?: string;
    apiKeyEnv?: string;
    temperature?: number;
  };
  /** 可选系统 Prompt 或 Claude Code / Agent SKILL.md 文件路径 */
  skillFile?: string;
  promptFile?: string;
  systemPrompt?: string;
  /** 若为 true（默认），World 中已声明的沙箱工具优先由 TwoClock 拦截执行，未声明工具透传给真实 MCP Server */
  preferWorldSandbox?: boolean;
  cwd?: string;
  toolOverrides?: Record<string, ToolOverride>;
  maxRetries?: number;
}

/** 创建 stdio MCP Server + SKILL.md 标准回归适配器 */
export function createMcpAdapter(options: McpAdapterOptions): TargetAdapter {
  const promptSource = options.skillFile ?? options.promptFile;
  const resolvedSystemPrompt =
    options.systemPrompt ??
    (promptSource ? loadPromptOrSkillFile(promptSource, options.cwd).systemPrompt : undefined);

  const descriptor: TargetDescriptor = {
    id: options.id,
    kind: "mcp",
    model: options.llm.model,
    provider: `${options.llm.kind}+mcp`,
    baseUrl: options.llm.baseUrl,
    promptFile: promptSource,
  };

  return {
    id: options.id,
    kind: "mcp",
    descriptor,
    toolOverrides: options.toolOverrides,
    async createSession(ctx): Promise<AgentSession> {
      const mcpClient = new McpStdioClient({
        command: options.command,
        args: options.args,
        env: options.env,
        cwd: options.cwd,
        timeoutMs: Math.min(ctx.budget.timeoutMs, 20_000),
      });
      await mcpClient.connect();
      const mcpTools = await mcpClient.listTools();

      // 合并 MCP Server 暴露的工具与 World 沙箱工具（MCP 描述覆盖同名 World 工具描述，便于测试 MCP 工具描述回归）
      const worldToolNames = new Set(ctx.tools.definitions.map((t) => t.name));
      const mergedMap = new Map<string, ToolDefinition>();
      for (const wt of ctx.tools.definitions) {
        mergedMap.set(wt.name, wt);
      }
      for (const mt of mcpTools) {
        const override = options.toolOverrides?.[mt.name];
        mergedMap.set(mt.name, {
          name: mt.name,
          description: override?.description ?? mt.description,
          parameters: override?.parameters ?? mt.parameters,
        });
      }
      const mergedDefinitions = Array.from(mergedMap.values());
      const preferWorld = options.preferWorldSandbox ?? true;

      // 构造桥接 ToolRuntime：沙箱工具走 TwoClock 隔离世界，MCP 专属工具透传至 stdio MCP Server
      const bridgedRuntime: ToolRuntime = {
        definitions: mergedDefinitions,
        async invoke(name: string, args: unknown): Promise<ToolInvokeResult> {
          if (preferWorld && worldToolNames.has(name)) {
            return ctx.tools.invoke(name, args);
          }
          const startedAt = Date.now();
          const mcpRes = await mcpClient.callTool(name, args);
          const durationMs = Date.now() - startedAt;
          if (!mcpRes.ok) {
            const error = { code: "MCP_TOOL_ERROR", message: mcpRes.errorMessage ?? "MCP call failed" };
            ctx.tools.recordExternalCall?.({
              tool: name,
              rawArgs: args,
              ok: false,
              error,
              durationMs,
            });
            return { ok: false, error, durationMs };
          }
          ctx.tools.recordExternalCall?.({
            tool: name,
            rawArgs: args,
            ok: true,
            output: mcpRes.output ?? null,
            durationMs,
          });
          return {
            ok: true,
            output: mcpRes.output ?? null,
            durationMs,
          };
        },
      };

      const innerAdapter =
        options.llm.kind === "anthropic"
          ? createAnthropicAdapter({
              id: options.id,
              model: options.llm.model,
              baseUrl: options.llm.baseUrl,
              apiKeyEnv: options.llm.apiKeyEnv,
              systemPrompt: resolvedSystemPrompt,
              temperature: options.llm.temperature,
              maxRetries: options.maxRetries,
            })
          : createOpenAiCompatAdapter({
              id: options.id,
              model: options.llm.model,
              baseUrl: options.llm.baseUrl,
              apiKeyEnv: options.llm.apiKeyEnv,
              systemPrompt: resolvedSystemPrompt,
              temperature: options.llm.temperature,
              maxRetries: options.maxRetries,
            });

      const innerSession = await innerAdapter.createSession({
        ...ctx,
        tools: bridgedRuntime,
      });

      return {
        sendUserMessage: (text) => innerSession.sendUserMessage(text),
        async dispose() {
          if (innerSession.dispose) {
            await innerSession.dispose().catch(() => undefined);
          }
          await mcpClient.close();
        },
      };
    },
  };
}
