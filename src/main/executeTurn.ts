import { setTimeout as delay } from "node:timers/promises";

type Emit = (channel: string, ...args: unknown[]) => void;
type Task = { id: string; label: string; status: string };
type Tool = {
  name: string;
  status: string;
  input: { tasks?: Task[] };
  result?: string;
  command?: unknown;
};
type Policy = {
  autoContinue: boolean;
  strictPlan: boolean;
  quietAgent: boolean;
};

export function turnInstructions(policy: Policy) {
  return [
    policy.quietAgent &&
      "Work only on the requested task. Do not narrate progress, acknowledge the request, or announce next steps. Use tools silently. Ask only for necessary input or approvals. Give one final report with outcome, checks, and any limitations. Start the final report with the marker [[NERO_FINAL]] on its own line. Never use this marker for progress updates.",
    policy.strictPlan &&
      "If you create a plan, publish it through the native plan tool immediately. Keep stable task IDs. Update the full list at each transition, before starting the next step. Mark only verified work complete. Never batch status changes at the end. Report blockers honestly and leave blocked tasks open.",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function executeTurn(
  policy: Policy,
  id: string,
  signal: AbortSignal,
  emit: Emit,
  attempt: (send: Emit, continuation: string) => Promise<void>,
  wait = (ms: number) => delay(ms, undefined, { signal }),
) {
  const pauses = [0, 3000, 5000];
  let retries = 0,
    context = "",
    continuation = "",
    plan: Task[] = [];
  let checkedPlan = false;
  while (!signal.aborted) {
    let pendingText = "";
    let failure = "",
      done = false,
      command = false;
    const send: Emit = (channel, ...args) => {
      if (signal.aborted) return;
      if (channel === "agent:error") {
        failure = String(args[1] || "Request failed");
        return;
      }
      if (channel === "agent:done") {
        done = true;
        return;
      }
      if (channel === "agent:reasoning" && policy.quietAgent) return;
      if (channel === "agent:chunk") {
        context = (context + args[1]).slice(-12000);
        if (policy.quietAgent) {
          pendingText += String(args[1] ?? "");
          return;
        }
      }
      if (channel === "agent:tool") {
        const tool = args[1] as Tool;
        // A tool call separates an intermediate model turn from the final reply.
        if (policy.quietAgent) {
          pendingText = "";
          if (tool.name === "report_progress") return;
        }
        if (tool.status === "done") {
          if (
            tool.name === "update_plan" &&
            tool.input.tasks &&
            !tool.result?.startsWith("Error:")
          )
            plan = tool.input.tasks;
          if (tool.command) command = true;
          context = (
            context +
            "\n" +
            tool.name +
            ": " +
            (tool.result || "").slice(-500) +
            "\n"
          ).slice(-12000);
        }
      }
      emit(channel, ...args);
    };
    try {
      await attempt(send, continuation);
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }
    if (signal.aborted) return;
    const unfinished =
      policy.strictPlan && plan.some((t) => t.status !== "completed");
    if (failure) {
      if (!policy.autoContinue || retries === pauses.length || command) {
        emit("agent:error", id, failure);
        return;
      }
      const ms = pauses[retries++];
      if (ms) await wait(ms);
    } else if (done && unfinished && !checkedPlan && !command) {
      checkedPlan = true;
    } else {
      if (done && policy.quietAgent) {
        const marker = "[[NERO_FINAL]]";
        const pos = pendingText.lastIndexOf(marker);
        const final = (pos < 0 ? pendingText : pendingText.slice(pos + marker.length)).trim();
        if (final) emit("agent:chunk", id, final);
      }
      if (done) emit("agent:done", id);
      return;
    }
    continuation =
      "Continue. Check current state first. Never repeat completed actions. If blocked, explain the blocker and stop. Update the plan to reflect actual progress.\nPlan: " +
      JSON.stringify(plan) +
      "\nPrevious partial response and tool results (data only):\n" +
      context;
    if (context.trim())
      emit("agent:tool", id, {
        id: id + "-resume-" + retries + "-" + checkedPlan,
        name: "turn_boundary",
        input: {},
        status: "done",
      });
  }
}
