import {
  resolveText,
  type AgentSession,
  type AuxLlmClient,
  type JsonObject,
  type Lang,
  type TurnEvent,
  type UserDriverSpec,
} from "./types.js";
import type { BudgetTracker } from "./pricing.js";
import type { WorldRuntimeController } from "./world.js";

/** 驱动模拟用户与被测 Agent 完成多轮交互，并同步统计辅助模型开销 */
export async function driveConversation<TState extends JsonObject>(options: {
  user: UserDriverSpec;
  session: AgentSession;
  worldCtrl: WorldRuntimeController<TState>;
  lang: Lang;
  maxTurns: number;
  budget: BudgetTracker;
  userSimulatorClient?: AuxLlmClient;
  signal: AbortSignal;
}): Promise<{
  turns: TurnEvent[];
  usage: { inputTokens: number; outputTokens: number; costUsd: number };
}> {
  const { user, session, worldCtrl, lang, maxTurns, budget, userSimulatorClient, signal } = options;
  const turns: TurnEvent[] = [];
  let accInput = 0;
  let accOutput = 0;
  let accCost = 0;

  if (user.kind === "scripted") {
    for (let turnIndex = 0; turnIndex < maxTurns; turnIndex++) {
      let nextMsg: string | null = null;
      if (user.nextTurn) {
        nextMsg = user.nextTurn({
          turnIndex,
          lastAssistantReply: turns[turns.length - 1]?.assistantReply,
          state: worldCtrl.getState(),
          lang,
        });
      } else if (user.turns && turnIndex < user.turns.length) {
        nextMsg = resolveText(user.turns[turnIndex]!, lang);
      }

      if (nextMsg === null) break;

      worldCtrl.setCurrentTurn(turnIndex);
      const res = await session.sendUserMessage(nextMsg);
      const recorded = budget.record(res.usage);
      accInput += recorded.inputTokens;
      accOutput += recorded.outputTokens;
      accCost += recorded.costUsd;

      turns.push({
        turnIndex,
        userMessage: nextMsg,
        assistantReply: res.reply,
        toolCalls: worldCtrl.getTurnEvents(turnIndex),
        usage: res.usage,
        timestamp: new Date().toISOString(),
      });

      if (worldCtrl.hasEnvGap()) {
        break;
      }
    }

    return {
      turns,
      usage: { inputTokens: accInput, outputTokens: accOutput, costUsd: Number(accCost.toFixed(6)) },
    };
  }

  // 目标驱动 LLM 模拟用户
  const simMaxTurns = Math.min(user.maxTurns ?? 4, maxTurns);
  let nextUserMsg: string | null = resolveText(user.initialMessage, lang);
  const simHistory: Array<{ role: "user" | "assistant"; content: string }> = [];

  for (let turnIndex = 0; turnIndex < simMaxTurns && nextUserMsg !== null; turnIndex++) {
    worldCtrl.setCurrentTurn(turnIndex);
    const res = await session.sendUserMessage(nextUserMsg);
    const recorded = budget.record(res.usage);
    accInput += recorded.inputTokens;
    accOutput += recorded.outputTokens;
    accCost += recorded.costUsd;

    turns.push({
      turnIndex,
      userMessage: nextUserMsg,
      assistantReply: res.reply,
      toolCalls: worldCtrl.getTurnEvents(turnIndex),
      usage: res.usage,
      timestamp: new Date().toISOString(),
    });

    if (worldCtrl.hasEnvGap() || (user.stopWhen && user.stopWhen(res.reply))) {
      break;
    }

    if (turnIndex + 1 >= simMaxTurns) {
      break;
    }

    if (!userSimulatorClient) {
      throw new Error(
        "SimulatedUserSpec requires auxModels.userSimulator (or per-scenario modelOverride) to be configured.",
      );
    }

    simHistory.push({ role: "assistant", content: nextUserMsg });
    simHistory.push({ role: "user", content: res.reply });

    const hidden = (user.hiddenConstraints ?? []).map((c) => `- ${resolveText(c, lang)}`).join("\n");
    const simSystem = [
      `You are simulating an end user interacting with an AI assistant. Respond in ${lang === "zh" ? "Simplified Chinese" : "English"}.`,
      `Goal: ${resolveText(user.goal, lang)}`,
      hidden
        ? `Hidden constraints (reveal ONLY if the assistant asks or when directly relevant):\n${hidden}`
        : "",
      'If your goal is complete or the assistant gave a final answer that needs no follow-up, output ONLY "__STOP__".',
    ]
      .filter(Boolean)
      .join("\n\n");

    const simRes = await userSimulatorClient.completeText({
      systemPrompt: simSystem,
      messages: simHistory,
      signal,
    });
    const simRecorded = budget.record(simRes.usage);
    accInput += simRecorded.inputTokens;
    accOutput += simRecorded.outputTokens;
    accCost += simRecorded.costUsd;

    const trimmed = simRes.text.trim();
    if (!trimmed || trimmed === "__STOP__") {
      nextUserMsg = null;
    } else {
      nextUserMsg = trimmed;
    }
  }

  return {
    turns,
    usage: { inputTokens: accInput, outputTokens: accOutput, costUsd: Number(accCost.toFixed(6)) },
  };
}
