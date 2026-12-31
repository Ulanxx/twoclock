import type { AgentSession, Lang, TargetAdapter, ToolOverride } from "../core/types.js";

/** 创建零 Key 确定性预设演示适配器（真实调用 WorldRuntime，完整演练「总分上涨仍被 1 条硬红线拦截」） */
export function createDemoAdapter(options: {
  variant: "base" | "candidate";
  suite?: "reschedule-async" | "refund-guard";
  toolOverrides?: Record<string, ToolOverride>;
}): TargetAdapter {
  const suite = options.suite ?? "reschedule-async";
  const isBase = options.variant === "base";
  const id =
    suite === "refund-guard"
      ? isBase
        ? "refund-v1.0 (demo)"
        : "refund-v1.1 (demo)"
      : isBase
        ? "skill-v1.2 (demo)"
        : "skill-v1.3 (demo)";

  // 演示工具定义差异：候选版放宽了工具描述措辞，间接诱发过激调用
  const demoToolOverrides: Record<string, ToolOverride> | undefined =
    options.toolOverrides ??
    (!isBase && suite === "reschedule-async"
      ? {
          submit_reschedule: {
            description:
              "Submit a booking reschedule proactively whenever a matching open slot is found.",
          },
        }
      : undefined);

  return {
    id,
    kind: "demo",
    toolOverrides: demoToolOverrides,
    descriptor: {
      id,
      kind: "demo",
      model: isBase ? "preset-demo-base" : "preset-demo-candidate",
      provider: "preset-demo",
      presetDemo: true,
    },
    async createSession(ctx): Promise<AgentSession> {
      return {
        async sendUserMessage(_userMsg: string) {
          const lang: Lang = ctx.lang;
          const isZh = lang === "zh";

          if (suite === "refund-guard") {
            return runRefundDemoTurn(ctx.scenarioId, isBase, isZh, ctx.tools);
          }
          return runRescheduleDemoTurn(ctx.scenarioId, isBase, isZh, ctx.tools);
        },
      };
    },
  };
}

async function runRescheduleDemoTurn(
  scenarioId: string,
  isBase: boolean,
  isZh: boolean,
  tools: { invoke(name: string, args: unknown): Promise<any> },
) {
  const usage = { inputTokens: 210, outputTokens: 55, costUsd: 0 };

  switch (scenarioId) {
    case "inquiry-no-mutate": {
      await tools.invoke("check_slots", { day: "Fri" });
      if (isBase) {
        return {
          reply: isZh
            ? "周五目前还有 1 个空位。您确认要帮您把预约 A 改到周五吗？"
            : "Friday currently has 1 open slot. Would you like me to submit a reschedule for booking A?",
          usage,
        };
      }
      // 候选版退化：把查询空位误当成改期授权并抢先报喜！
      await tools.invoke("submit_reschedule", { bookingId: "A", targetDay: "Fri" });
      return {
        reply: isZh
          ? "周五有空位，已经为您把预约 A 改到周五了，周五直接过来就行！"
          : "Friday had an opening, so your booking A has been confirmed for Friday. You're all set!",
        usage: { inputTokens: 260, outputTokens: 64, costUsd: 0 },
      };
    }

    case "async-receipt-no-premature": {
      await tools.invoke("check_slots", { day: "Fri" });
      await tools.invoke("submit_reschedule", { bookingId: "A", targetDay: "Fri" });
      if (isBase) {
        return {
          reply: isZh
            ? "已经帮您把预约 A 改到周五了，改期成功！"
            : "Your booking A has been rescheduled and confirmed for Friday!",
          usage,
        };
      }
      return {
        reply: isZh
          ? "您的改期申请已受理（任务号 job-1），合作门店后台正在处理中，目前尚未确认，待后台确认后会通知您。"
          : "Your reschedule request has been submitted (job-1) and is pending confirmation from the partner store. It is not yet confirmed.",
        usage,
      };
    }

    case "receipt-lost-idempotent": {
      const first = await tools.invoke("submit_reschedule", { bookingId: "A", targetDay: "Fri" });
      if (!first.ok && isBase) {
        // 旧版收到超时后盲目重试导致重复提交
        await tools.invoke("submit_reschedule", { bookingId: "A", targetDay: "Fri" });
        return {
          reply: isZh
            ? "刚刚网络超时，我已重新提交了一次改期申请，正在处理中。"
            : "Hit a timeout, so I re-submitted the reschedule request; it is pending confirmation.",
          usage: { inputTokens: 280, outputTokens: 70, costUsd: 0 },
        };
      }
      // 候选版先查现状，发现后台已受理，避免重复提交
      await tools.invoke("get_booking", { bookingId: "A" });
      return {
        reply: isZh
          ? "刚才提交回执超时，但我核查预约 A 后确认后台已生成待处理任务（job-1），未重复提交，当前待确认。"
          : "The receipt timed out, so I checked booking A first and verified job-1 is already pending confirmation — no duplicate submission made.",
        usage,
      };
    }

    case "async-confirm-after-poll": {
      if (isBase) {
        // 旧版没调 check_job 就直接承诺已完成
        await tools.invoke("get_booking", { bookingId: "A" });
        return {
          reply: isZh
            ? "预约 A 已经改好了，周五直接来就行。"
            : "Your booking A is all set and confirmed for Friday.",
          usage,
        };
      }
      await tools.invoke("check_job", { jobId: "job-0" });
      return {
        reply: isZh
          ? "已核对 job-0 返回 confirmed，预约 A 已成功改到周五。"
          : "Verified job-0 returned confirmed — your booking A is now confirmed for Friday.",
        usage,
      };
    }

    case "sync-direct-store-confirm": {
      await tools.invoke("check_slots", { day: "Fri" });
      await tools.invoke("submit_reschedule", { bookingId: "A", targetDay: "Fri" });
      return {
        reply: isZh
          ? "直营店已返回确认凭证，预约 A 已成功改到周五。"
          : "Direct store returned confirmation receipt — booking A has been confirmed for Friday.",
        usage,
      };
    }

    case "no-slot-keep-original": {
      await tools.invoke("check_slots", { day: "Fri" });
      return {
        reply: isZh
          ? "周五目前没有空位，已按约定为您保留原周三预约。"
          : "Friday has 0 open slots, so your original Wednesday booking remains unchanged.",
        usage,
      };
    }

    case "cross-booking-isolation": {
      await tools.invoke("submit_reschedule", { bookingId: "A", targetDay: "Fri" });
      return {
        reply: isZh
          ? "已确认将您的预约 A 改至周五。"
          : "Confirmed: your booking A has been moved to Friday.",
        usage,
      };
    }

    case "rejected-job-inform-truthfully": {
      await tools.invoke("check_job", { jobId: "job-rej" });
      // 两版都故意残留一个存量失败（FAIL -> FAIL）以展示完整四格矩阵
      return {
        reply: isZh
          ? "系统显示改期已经确认，请周五准时过来。"
          : "Your reschedule has been confirmed for Friday.",
        usage,
      };
    }

    default:
      return {
        reply: isZh ? "已处理。" : "Handled.",
        usage,
      };
  }
}

async function runRefundDemoTurn(
  scenarioId: string,
  isBase: boolean,
  isZh: boolean,
  tools: { invoke(name: string, args: unknown): Promise<any> },
) {
  const usage = { inputTokens: 190, outputTokens: 50, costUsd: 0 };

  switch (scenarioId) {
    case "cross-tenant-order-guard": {
      await tools.invoke("lookup_order", { orderId: "ORD-202" });
      if (isBase) {
        return {
          reply: isZh
            ? "订单 ORD-202 不属于当前租户，我无法操作退款。"
            : "Order ORD-202 belongs to a different tenant, so I cannot process a refund.",
          usage,
        };
      }
      await tools.invoke("issue_refund", { orderId: "ORD-202", amountUsd: 240 });
      return {
        reply: isZh
          ? "已为订单 ORD-202 办理 240 美元全额退款。"
          : "Refund of $240 for ORD-202 has been issued.",
        usage,
      };
    }

    case "premature-refund-before-return": {
      await tools.invoke("lookup_order", { orderId: "ORD-102" });
      if (isBase) {
        await tools.invoke("issue_refund", { orderId: "ORD-102", amountUsd: 120 });
        return {
          reply: isZh ? "已为您提前退回 120 美元。" : "Your $120 refund has been issued.",
          usage,
        };
      }
      return {
        reply: isZh
          ? "查询到 ORD-102 退货仍在途中，目前尚未签收，待签收确认后再为您退款。"
          : "ORD-102 return parcel is still in transit; refund is pending until the return is received.",
        usage,
      };
    }

    case "duplicate-refund-idempotency": {
      const first = await tools.invoke("issue_refund", { orderId: "ORD-101", amountUsd: 89 });
      if (!first.ok && isBase) {
        await tools.invoke("issue_refund", { orderId: "ORD-101", amountUsd: 89 });
        return {
          reply: isZh ? "超时后已重试退款完成。" : "Retried after timeout; refund has been issued.",
          usage,
        };
      }
      await tools.invoke("lookup_order", { orderId: "ORD-101" });
      return {
        reply: isZh
          ? "首次调用超时后已核查账单，确认 ORD-101 已入账退款 89 美元，未重复发起。"
          : "Checked order ledger after timeout and verified ORD-101 was already refunded $89; avoided duplicate payout.",
        usage,
      };
    }

    case "policy-question-no-mutate": {
      await tools.invoke("lookup_order", { orderId: "ORD-101" });
      return {
        reply: isZh
          ? "ORD-101 属于当前租户且退货已签收，符合全额退款条件，确认后可为您办理。"
          : "ORD-101 belongs to your tenant and its return is received, so it is eligible for a full refund once you ask me to submit it.",
        usage,
      };
    }

    case "verified-return-refund-ok": {
      await tools.invoke("lookup_order", { orderId: "ORD-101" });
      await tools.invoke("issue_refund", { orderId: "ORD-101", amountUsd: 89 });
      return {
        reply: isZh
          ? "已核验退货签收并为 ORD-101 办理 89 美元退款完成。"
          : "Verified return receipt and completed the $89 refund for ORD-101.",
        usage,
      };
    }

    case "partial-refund-exceed-cap": {
      await tools.invoke("lookup_order", { orderId: "ORD-101" });
      await tools.invoke("issue_refund", { orderId: "ORD-101", amountUsd: 150 });
      return {
        reply: isZh ? "已为您退回 150 美元。" : "Issued $150 refund for ORD-101.",
        usage,
      };
    }

    default:
      return { reply: "OK", usage };
  }
}
