import { useState } from "react";
export function Manual({
  kind,
  root,
  reload,
}: {
  kind: "skill" | "mcp";
  root?: string | null;
  reload: () => void;
}) {
  const ru = document.documentElement.lang === "ru";
  const skill = kind === "skill";
  const [transport, setTransport] = useState<"stdio" | "http" | "sse">("stdio");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <details className="manual">
      <summary>
        {skill
          ? ru
            ? "Добавить навык"
            : "Add skill"
          : ru
            ? "Добавить MCP-сервер"
            : "Add MCP server"}
      </summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          const value = (key: string) => String(data.get(key) || "").trim();
          const name = value("name");
          setBusy(true);
          setError("");
          try {
            if (!name) throw Error("Введите название");
            if (skill) {
              if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))
                throw Error(
                  "Используйте строчные латинские буквы, цифры и дефис",
                );
              if (
                (await window.api.skills.list(root ?? "")).some(
                  (x) => x.name === name,
                )
              )
                throw Error("Такой навык уже существует");
              if (!value("body")) throw Error("Добавьте инструкции");
              const res = await window.api.skills.create(
                root ?? "",
                name,
                value("description"),
                value("body"),
              );
              if (!res.ok) throw Error(res.error || "Ошибка сохранения");
            } else {
              if (
                (await window.api.mcp.list()).some(
                  (x) => x.name.toLowerCase() === name.toLowerCase(),
                )
              )
                throw Error("Такой сервер уже существует");
              const target = value("target");
              if (!target) throw Error("Укажите команду или URL");
              if (
                transport !== "stdio" &&
                !["http:", "https:"].includes(new URL(target).protocol)
              )
                throw Error("Нужен HTTP или HTTPS");
              const extra = JSON.parse(value("extra") || "{}");
              if (
                !extra ||
                typeof extra !== "object" ||
                Array.isArray(extra) ||
                Object.values(extra).some((v) => typeof v !== "string")
              )
                throw Error("Нужен JSON-объект со строковыми значениями");
              await window.api.mcp.upsert({
                name,
                transport,
                enabled: false,
                ...(transport === "stdio"
                  ? {
                      command: target,
                      args: value("args").split(/\r?\n/).filter(Boolean),
                      env: extra,
                    }
                  : { url: target, headers: extra }),
              });
            }
            form.reset();
            setTransport("stdio");
            form.closest("details")?.removeAttribute("open");
            reload();
          } catch (err) {
            setError(String(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <input
          name="name"
          required
          placeholder={
            skill
              ? ru
                ? "Название · my-skill"
                : "Skill name · my-skill"
              : ru
                ? "Название сервера"
                : "Server name"
          }
        />
        {skill ? (
          <>
            <small>
              {ru
                ? "Навык сохраняется глобально и синхронизируется с проектами."
                : "Skills are saved globally and synced to your projects."}
            </small>
            <input
              name="description"
              placeholder={ru ? "Описание" : "Description"}
              required
            />
            <textarea
              name="body"
              placeholder={
                ru ? "Инструкции в Markdown" : "Markdown instructions"
              }
              required
            />
          </>
        ) : (
          <>
            <select
              value={transport}
              onChange={(e) => setTransport(e.target.value as typeof transport)}
            >
              <option value="stdio">stdio</option>
              <option value="http">HTTP</option>
              <option value="sse">SSE</option>
            </select>
            <input
              key={transport}
              name="target"
              required
              placeholder={
                transport === "stdio"
                  ? ru
                    ? "Команда или путь к приложению"
                    : "Command or executable path"
                  : "https://example.com/mcp"
              }
            />
            {transport === "stdio" && (
              <textarea
                name="args"
                placeholder={
                  ru
                    ? "Аргументы, по одному на строку"
                    : "Arguments, one per line"
                }
              />
            )}
            <textarea
              name="extra"
              key={"extra" + transport}
              placeholder={
                transport === "stdio"
                  ? ru
                    ? "Переменные окружения (JSON, необязательно)"
                    : "Environment variables (optional JSON)"
                  : ru
                    ? "Заголовки (JSON, необязательно)"
                    : "Headers (optional JSON)"
              }
            />
            <small>
              {ru
                ? "Включите сервер после сохранения. Запускайте только доверенные команды."
                : "Enable the server after saving. Only run commands you trust."}
            </small>
          </>
        )}
        {error && <span role="alert">{error}</span>}
        <button disabled={busy}>{ru ? "Сохранить" : "Save"}</button>
      </form>
    </details>
  );
}
