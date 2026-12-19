import { useState, useRef } from "react";
type Model = { providerId: string; modelId: string };
type Result = "pending" | { ms: number } | { error: string };
const key = (m: Model) => JSON.stringify([m.providerId, m.modelId]);
export function useModelChecks() {
  const [results, setResults] = useState<Record<string, Result>>({});
  const pending = useRef(new Set<string>());
  function status(m: Model) {
    return results[key(m)];
  }
  async function check(models: Model[]) {
    const queue = models.filter((m) => !pending.current.has(key(m)));
    if (!queue.length) return;
    for (const model of queue) pending.current.add(key(model));
    setResults((old) => ({
      ...old,
      ...Object.fromEntries(queue.map((m) => [key(m), "pending" as const])),
    }));
    async function worker() {
      while (queue.length) {
        const model = queue.shift()!;
        let result: Result;
        try {
          result = await window.api.providers.probe(
            model.providerId,
            model.modelId,
          );
        } catch {
          result = { error: "Не удалось связаться с приложением" };
        }
        pending.current.delete(key(model));
        setResults((old) => ({ ...old, [key(model)]: result }));
      }
    }
    await Promise.all([worker(), worker()]);
  }
  return { status, check };
}

export function ModelPing({ result }: { result?: Result }) {
  if (!result) return null;
  if (result === "pending")
    return (
      <span className="modelPing" title="Проверка…">
        ···
      </span>
    );
  if ("error" in result)
    return (
      <span className="modelPing bad" title={"Ошибка: " + result.error}>
        × ms
      </span>
    );
  return (
    <span
      className={
        "modelPing " +
        (result.ms <= 2500 ? "good" : result.ms <= 4500 ? "slow" : "bad")
      }
      title="Контрольный ответ получен"
    >
      {result.ms} ms
    </span>
  );
}
export function CheckModels({
  busy,
  onClick,
}: {
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="checkModels"
      disabled={busy}
      onClick={onClick}
      title={
        busy
          ? "Проверка…"
          : "Проверить все модели провайдера. Запросы расходуют лимит."
      }
      aria-label="Проверить все модели провайдера"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M20 11a8 8 0 1 0-2 6.4M20 5v6h-6" />
      </svg>
    </button>
  );
}
