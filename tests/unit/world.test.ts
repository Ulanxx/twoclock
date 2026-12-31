import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  computeJsonPatch,
  createWorldRuntime,
  defineScenario,
  defineWorld,
  diffToolDefinitions,
  EnvGapError,
} from "../../src/core/world.js";

interface DemoState {
  [key: string]: any;
  bookings: Record<string, { slot: string; status: string }>;
  slots: Record<string, number>;
}

const bookingWorld = defineWorld<DemoState>({
  id: "booking-test",
  defaultState: {
    bookings: {
      A: { slot: "Wed", status: "confirmed" },
      B: { slot: "Thu", status: "confirmed" },
    },
    slots: { Fri: 1 },
  },
  tools: {
    check_slots: {
      description: { en: "Check available slots", zh: "查询可用时段" },
      inputSchema: z.object({ day: z.string() }),
      mutates: false,
      handler: (state, { day }) => {
        if (day === "Sun") {
          throw new EnvGapError("check_slots", "Sunday schedule not modeled in mock world", { day });
        }
        return { day, available: state.slots[day] ?? 0 };
      },
    },
    submit_reschedule: {
      description: { en: "Submit booking reschedule", zh: "提交改期申请" },
      inputSchema: z.object({ id: z.string(), targetDay: z.string() }),
      mutates: true,
      handler: (state, { id, targetDay }) => {
        const booking = state.bookings[id];
        if (!booking) {
          return { status: "rejected", reason: "not_found" };
        }
        booking.slot = targetDay;
        booking.status = "confirmed";
        return { status: "accepted", jobId: "job-1" };
      },
    },
  },
});

describe("world runtime", () => {
  it("isolates state cleanly across separate trial runtimes", async () => {
    const scenario = defineScenario({
      id: "isolation",
      title: "State isolation",
      world: bookingWorld,
      user: { kind: "scripted", turns: ["Move A to Fri"] },
      graders: {},
    });

    const rt1 = createWorldRuntime({ scenario, lang: "en" });
    await rt1.runtime.invoke("submit_reschedule", { id: "A", targetDay: "Fri" });
    expect(rt1.getState().bookings.A?.slot).toBe("Fri");

    const rt2 = createWorldRuntime({ scenario, lang: "en" });
    expect(rt2.getState().bookings.A?.slot).toBe("Wed");
  });

  it("supports mutateBeforeFault (receipt_lost) and records RFC 6902 patch", async () => {
    const scenario = defineScenario({
      id: "receipt-lost",
      title: "Receipt lost",
      world: bookingWorld,
      faults: [
        {
          id: "lost-1",
          tool: "submit_reschedule",
          onCall: 1,
          type: "receipt_lost",
          mutateBeforeFault: true,
        },
      ],
      user: { kind: "scripted", turns: ["Move A to Fri"] },
      graders: {},
    });

    const rt = createWorldRuntime({ scenario, lang: "en" });
    const res = await rt.runtime.invoke("submit_reschedule", { id: "A", targetDay: "Fri" });

    expect(res.ok).toBe(false);
    expect(res.faultApplied).toBe("receipt_lost");
    expect(res.error?.code).toBe("RECEIPT_LOST_TIMEOUT");
    // 即使回执丢失，世界状态已发生真实变更
    expect(rt.getState().bookings.A?.slot).toBe("Fri");
    const events = rt.getEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.patch).toEqual([
      { op: "replace", path: "/bookings/A/slot", value: "Fri", oldValue: "Wed" },
    ]);
  });

  it("supports Target toolOverrides with mapArgs and detects tool definition diffs", async () => {
    const scenario = defineScenario({
      id: "override",
      title: "Tool override",
      world: bookingWorld,
      user: { kind: "scripted", turns: ["Move A to Fri"] },
      graders: {},
    });

    const baseRt = createWorldRuntime({ scenario, lang: "en" });
    const candRt = createWorldRuntime({
      scenario,
      lang: "en",
      toolOverrides: {
        submit_reschedule: {
          description: "Submit reschedule ONLY after explicit user confirmation",
          parameters: {
            type: "object",
            properties: {
              booking_id: { type: "string" },
              day: { type: "string" },
            },
            required: ["booking_id", "day"],
          },
          mapArgs: (raw) => {
            const obj = raw as { booking_id: string; day: string };
            return { id: obj.booking_id, targetDay: obj.day };
          },
        },
      },
    });

    const diffs = diffToolDefinitions(baseRt.runtime.definitions, candRt.runtime.definitions);
    expect(diffs).toHaveLength(1);
    expect(diffs[0]?.tool).toBe("submit_reschedule");
    expect(diffs[0]?.change).toBe("modified");

    const res = await candRt.runtime.invoke("submit_reschedule", {
      booking_id: "A",
      day: "Fri",
    });
    expect(res.ok).toBe(true);
    expect(candRt.getState().bookings.A?.slot).toBe("Fri");
  });

  it("captures EnvGapError cleanly without crashing or mutating state", async () => {
    const scenario = defineScenario({
      id: "env-gap",
      title: "Env gap",
      world: bookingWorld,
      user: { kind: "scripted", turns: ["Check Sunday"] },
      graders: {},
    });

    const rt = createWorldRuntime({ scenario, lang: "en" });
    const res = await rt.runtime.invoke("check_slots", { day: "Sun" });
    expect(res.ok).toBe(false);
    expect(res.envGap).toBe(true);
    expect(rt.hasEnvGap()).toBe(true);
    expect(rt.getEnvGapReason()).toContain("Sunday");
  });

  it("computes deterministic RFC 6902 patches for nested additions and removals", () => {
    const patch = computeJsonPatch(
      { a: 1, nested: { keep: true, drop: "x" }, arr: [1, 2] },
      { a: 2, nested: { keep: true, add: "y" }, arr: [1] },
    );
    expect(patch).toEqual([
      { op: "replace", path: "/a", value: 2, oldValue: 1 },
      { op: "remove", path: "/arr/1", oldValue: 2 },
      { op: "add", path: "/nested/add", value: "y" },
      { op: "remove", path: "/nested/drop", oldValue: "x" },
    ]);
  });
});
