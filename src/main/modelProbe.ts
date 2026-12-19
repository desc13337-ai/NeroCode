export type ProbeResult = { ms: number } | { error: string };

export function probeFailure(reason: unknown, secret = ""): ProbeResult {
  let text = reason instanceof Error ? reason.message : String(reason);
  if (secret) text = text.split(secret).join("[скрыто]");
  const status = text.match(/Request failed \((\d+)\):\s*([\s\S]*)/);
  if (status) {
    try {
      const body = JSON.parse(status[2]);
      text =
        "HTTP " +
        status[1] +
        " · " +
        (body.error?.message ||
          body.message ||
          body.error ||
          "Запрос отклонён");
    } catch {
      text = "HTTP " + status[1] + " · " + status[2];
    }
  }
  return {
    error:
      text
        .replace(/(?:Bearer\s+|sk-|[?&]key=)[^\s"'&]+/gi, "[скрыто]")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 240) || "Нет ответа",
  };
}

export function probeReply(
  expected: string,
  reply: string,
  ms: number | undefined,
  done: boolean,
): ProbeResult {
  if (!done) return { error: "Соединение прервано до завершения ответа" };
  if (ms === undefined || !reply.trim())
    return { error: "Модель не вернула текст" };
  if (reply.trim() !== expected)
    return { error: "Ответ не совпал с контрольной строкой" };
  return { ms: Math.round(Math.max(0, ms)) };
}
