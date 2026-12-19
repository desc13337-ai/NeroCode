import {useApp} from "../../state/AppContext";
import {ARCHIVE_TTL} from "../../state/appReducer";
import { move } from "../../lib/move";
import type { StoredModel } from "../../services/providersService";
import { Manual } from "./Manual";
import { Profile, ProfileName } from "../../Profile";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  Settings as Gear,
  Palette,
  Bot,
  Sparkles,
  ChevronDown,
  Check,
  Search,
  ArrowUpRight,
  Eye,
  EyeOff,
  X,
  Trash2,
  Plus,
  Loader2,
  Server,
  Copy,
  ExternalLink,
  Download,
  Puzzle,
  PlugZap,
} from "../icons/lucide";
import type { LucideIcon } from "../icons/lucide";
import { useI18n, useT } from "../../i18n";
import {
  emit as emitAppEvent,
  on as onAppEvent,
  takeSettingsSection,
} from "../../lib/appEvents";
import {
  LANGUAGES,
  type Lang as UiLang,
  type TKey,
} from "../../i18n/translations";
import { applyThemeId, getThemeId } from "../../lib/theme";
import { THEMES, getThemeDef } from "../../theme/themes";
import { getSoundsEnabled, setSoundsEnabled } from "../../lib/sounds";
import { GoogleIcon, RainbowButton } from "../ui/RainbowButton";
import { KNOWN_PROVIDERS, type ProviderDef } from "../../domain/providers";
import {
  providersService,
  type ProviderApi,
  type ProviderConfig,
  type ProvidersState,
} from "../../services/providersService";
import { PERSONALIZE_PROMPT_MAX_LENGTH } from "../../../../shared/personalize";
import "./SettingsView.css";

type Section =
  "agents" | "general" | "appearance" | "skills" | "mcp" | "providers";
type SettingsHost = "ide" | "agent";

const SettingsHostContext = createContext<SettingsHost>("ide");

interface NavItem {
  id: Section;
  labelKey?: TKey;
  label?: string;
  icon: LucideIcon;
  external?: string;
}

interface NavGroup {
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    items: [
      { id: "general", labelKey: "settings.nav.general", icon: Gear },
      { id: "appearance", labelKey: "settings.nav.appearance", icon: Palette },
      { id: "agents", label: "Agents", icon: Bot },
    ],
  },
  {
    items: [
      { id: "skills", labelKey: "settings.nav.skills", icon: Puzzle },
      { id: "mcp", label: "MCP", icon: PlugZap },
      { id: "providers", labelKey: "settings.nav.providers", icon: Bot },
    ],
  },
];

interface SettingsViewProps {
  onClose: () => void;
  activeRepositoryPath: string | null;
  host?: SettingsHost;
}

function SettingsViewBase({
  onClose,
  activeRepositoryPath,
  host = "ide",
}: SettingsViewProps): JSX.Element {
  const t = useT();
  const [section, setSection] = useState<Section>(
    () => (takeSettingsSection() as Section) ?? "general",
  );

  useEffect(() => {
    return onAppEvent("settings:section", ({ section: s }) => {
      setSection(s as Section);
    });
  }, []);

  return (
    <SettingsHostContext.Provider value={host}>
      <section
        className="settings"
        data-host={host}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-window-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="settings__window-header">
          <h2 id="settings-window-title" className="settings__window-title">
            {t("settings.title")}
          </h2>
          <button
            type="button"
            className="settings__window-close"
            aria-label={t("settings.close")}
            title={t("settings.close")}
            onClick={onClose}
          >
            <X size={19} strokeWidth={2.2} />
          </button>
        </header>

        <div className="settings__body">
          <aside className="settings__sidebar">
            <nav className="settings__nav" aria-label={t("settings.sections")}>
              {NAV_GROUPS.map((group, gi) => (
                <div key={gi} className="settings__nav-group">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = !item.external && section === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`settings__nav-item${active ? " settings__nav-item--active" : ""}`}
                        onClick={() => {
                          if (item.external) {
                            window.open(item.external, "_blank");
                          } else {
                            setSection(item.id);
                          }
                        }}
                      >
                        <Icon size={15} />
                        <span>
                          {item.label ??
                            (item.labelKey ? t(item.labelKey) : item.id)}
                        </span>
                        {item.external && (
                          <ArrowUpRight
                            size={14}
                            className="settings__nav-external"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </aside>

          <main className="settings__main">
            <div key={section} className="settings__main-content">
              {section === "agents" && <Profile />}
              {section === "general" && <GeneralSection />}
              {section === "providers" && <ProvidersSection />}
              {section === "skills" && (
                <SkillsSection root={activeRepositoryPath} />
              )}
              {section === "mcp" && <McpSection />}
              {section === "appearance" && <AppearanceSection />}
            </div>
          </main>
        </div>
      </section>
    </SettingsHostContext.Provider>
  );
}

export const SettingsView = memo(SettingsViewBase);

function ArchivedChats(){
  const {state,dispatch}=useApp();
  const [open,setOpen]=useState(false);
  const items=Object.values(state.archived??{}).filter(c=>Date.now()-c.archivedAt<ARCHIVE_TTL).sort((a,b)=>b.archivedAt-a.archivedAt);
  return <>
    <SectionLabel>История чатов</SectionLabel>
    <Card>
      <Row title="Восстановить старые чаты" subtitle="Закрытые и удалённые чаты хранятся 14 дней."
        trailing={<button type="button" className="settings__provider-action" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?"Скрыть":"Показать"} · {items.length}</button>}/>
      {open && !items.length && <Row title="Нет чатов для восстановления" trailing={null}/>}
      {open && items.map(c=><div key={c.id}><Divider/><Row title={c.title}
        subtitle={(c.repositoryPath||"Без проекта")+" · до "+new Date(c.archivedAt+ARCHIVE_TTL).toLocaleString("ru-RU")}
        trailing={<button type="button" className="settings__provider-action" onClick={()=>dispatch({type:"RESTORE_CHAT",id:c.id})}>Восстановить</button>}/></div>)}
    </Card>
  </>;
}

function GeneralSection(): JSX.Element {
  type ShellKind =
    "auto" | "cmd" | "powershell" | "pwsh" | "bash" | "zsh" | "gitbash";
  type PanelLayout = "files-left" | "chat-left";
  interface General {
    language: UiLang;
    defaultShell: ShellKind;
    enterToSend: boolean;
    autosave: boolean;
    restoreOnStart: boolean;
    autoUpdate: boolean;
    telemetry: boolean;
    terminalAutoScroll: boolean;
    richFileIcons: boolean;
    panelLayout: PanelLayout;
    pluginDebugMode?: boolean;
    personalizePrompt: string;
    autoContinue: boolean;
    strictPlan: boolean;
    quietAgent: boolean;
    collapseWork: boolean;
  }

  const t = useT();
  const { setLang } = useI18n();
  const [s, setS] = useState<General | null>(null);
  const [personalizeDraft, setPersonalizeDraft] = useState("");
  const [personalizeSaving, setPersonalizeSaving] = useState(false);
  const personalizeDirtyRef = useRef(false);

  useEffect(() => {
    const reload = (): void => {
      void window.api.settings.getGeneral().then((g) => {
        const next = g as General;
        setS(next);
        if (!personalizeDirtyRef.current) {
          setPersonalizeDraft(next.personalizePrompt ?? "");
        }
        if (g?.language) setLang(g.language as UiLang);
      });
    };
    reload();
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [setLang]);

  function update(patch: Partial<General>): void {
    if (!s) return;
    const next = { ...s, ...patch };
    setS(next);
    if (patch.panelLayout) {
      window.localStorage.setItem("crabcode.panelLayout", patch.panelLayout);
      emitAppEvent("layout:changed", { layout: patch.panelLayout });
    }
    void window.api.settings.setGeneral(
      patch as unknown as Record<string, unknown>,
    );
  }

  async function savePersonalize(): Promise<void> {
    if (!s || personalizeSaving) return;
    const next = personalizeDraft.slice(0, PERSONALIZE_PROMPT_MAX_LENGTH);
    setPersonalizeSaving(true);
    try {
      const saved = (await window.api.settings.setGeneral({
        personalizePrompt: next,
      })) as Partial<General>;
      const confirmed =
        typeof saved.personalizePrompt === "string"
          ? saved.personalizePrompt
          : next;
      personalizeDirtyRef.current = false;
      setPersonalizeDraft(confirmed);
      setS((current) =>
        current ? { ...current, personalizePrompt: confirmed } : current,
      );
    } catch (error) {
      personalizeDirtyRef.current = true;
      console.error("Failed to save Personalize instructions:", error);
    } finally {
      setPersonalizeSaving(false);
    }
  }

  function discardPersonalize(): void {
    if (!s) return;
    personalizeDirtyRef.current = false;
    setPersonalizeDraft(s.personalizePrompt);
  }

  function changePersonalize(next: string): void {
    personalizeDirtyRef.current = next !== s?.personalizePrompt;
    setPersonalizeDraft(next);
  }

  if (!s) return <></>;

  const personalizeDirty = personalizeDraft !== s.personalizePrompt;

  return (
    <>
      <header className="settings__page-header">
        <h1 className="settings__page-title">{t("settings.general.title")}</h1>
      </header>

      <Card>
        <Row
          title={
            document.documentElement.lang === "ru" ? "Ваше имя" : "Your name"
          }
          trailing={<ProfileName />}
        />
      </Card>
      <SectionLabel>Работа агента</SectionLabel>
      <Card>
        {([
          ["autoContinue","Продолжать после ошибки","До трёх повторов — сразу, через 3 и 5 секунд. Возможен дополнительный расход лимита."],
          ["strictPlan","Следить за планом","Обновлять задачи по ходу работы и проверять незавершённые пункты перед отчётом."],
          ["quietAgent","Только итоговый отчёт","Без промежуточных комментариев. Вопросы и запросы разрешений остаются."],
          ["collapseWork","Сворачивать ход работы","С начала работы собирать мысли, комментарии и команды в одном свёрнутом блоке."],
        ] as const).map(([key,title,subtitle],i)=>(
          <div key={key}>
            {i>0 && <Divider/>}
            <Row title={title} subtitle={subtitle} trailing={<Toggle checked={s[key]} onChange={value=>{
              update({[key]:value});
              if(key==="collapseWork") window.dispatchEvent(new CustomEvent("nero:collapse",{detail:value}));
            }}/>}/>
          </div>
        ))}
      </Card>
      <SectionLabel>{t("settings.general.interface")}</SectionLabel>
      <div className="settings__group">
        <Card>
          <Row
            title={t("settings.general.language")}
            subtitle={t("settings.general.languageSub")}
            trailing={
              <Select
                value={s.language}
                options={LANGUAGES.map((l) => ({
                  value: l.code,
                  label: l.label,
                }))}
                onChange={(v) => {
                  update({ language: v as UiLang });
                  setLang(v as UiLang);
                }}
              />
            }
          />
          <Divider />
          <Row
            title={t("settings.general.panelLayout")}
            subtitle={t("settings.general.panelLayoutSub")}
            trailing={
              <Select
                value={s.panelLayout}
                options={[
                  {
                    value: "files-left",
                    label: t("settings.general.layoutFilesLeft"),
                  },
                  {
                    value: "chat-left",
                    label: t("settings.general.layoutChatLeft"),
                  },
                ]}
                onChange={(v) => update({ panelLayout: v as PanelLayout })}
              />
            }
          />
          <Divider />
          <Row
            title={t("settings.general.terminal")}
            subtitle={t("settings.general.terminalSub")}
            trailing={
              <Select
                value={s.defaultShell}
                options={[
                  { value: "auto", label: "Auto (system default)" },
                  { value: "cmd", label: "cmd.exe" },
                  { value: "powershell", label: "PowerShell" },
                  { value: "pwsh", label: "PowerShell 7 (pwsh)" },
                  { value: "bash", label: "bash" },
                  { value: "zsh", label: "zsh" },
                  { value: "gitbash", label: "Git Bash" },
                ]}
                onChange={(v) => update({ defaultShell: v as ShellKind })}
              />
            }
          />
        </Card>
      </div>

      <SectionLabel>{t("settings.general.personalize")}</SectionLabel>
      <div className="settings__group settings__personalize">
        <p
          id="settings-personalize-description"
          className="settings__personalize-description"
        >
          {t("settings.general.personalizeSub")}
        </p>
        <textarea
          className="settings__personalize-input"
          value={personalizeDraft}
          placeholder={t("settings.general.personalizePlaceholder")}
          aria-label={t("settings.general.personalize")}
          aria-describedby="settings-personalize-description"
          maxLength={PERSONALIZE_PROMPT_MAX_LENGTH}
          spellCheck="true"
          disabled={personalizeSaving}
          onChange={(event) => changePersonalize(event.target.value)}
        />
        {personalizeDirty && (
          <div className="settings__personalize-actions">
            <Button
              variant="primary"
              className="settings__personalize-save"
              onClick={() => void savePersonalize()}
              disabled={personalizeSaving}
            >
              {t("settings.general.personalizeSave")}
            </Button>
            <Button
              className="settings__personalize-discard"
              onClick={discardPersonalize}
              disabled={personalizeSaving}
            >
              {t("settings.general.personalizeDiscard")}
            </Button>
          </div>
        )}
      </div>

      <SectionLabel>{t("settings.general.editorTerminal")}</SectionLabel>
      <div className="settings__group">
        <Card>
          <Row
            title={t("settings.general.restore")}
            subtitle={t("settings.general.restoreSub")}
            trailing={
              <Toggle
                checked={s.restoreOnStart}
                onChange={(v) => update({ restoreOnStart: v })}
              />
            }
          />
          <Divider />
          <Row
            title={t("settings.general.termScroll")}
            subtitle={t("settings.general.termScrollSub")}
            trailing={
              <Toggle
                checked={s.terminalAutoScroll}
                onChange={(v) => update({ terminalAutoScroll: v })}
              />
            }
          />
        </Card>
      </div>
      <ArchivedChats/>
    </>
  );
}

interface ConnectInitial {
  models?: StoredModel[];
  editId?: string;
  catalogId: string;
  name: string;
  api: ProviderApi;
  baseUrl: string;
  defaultModel?: string;
  modelLabel?: string;
  hasKey?: boolean;
}

interface ProviderDrag {
  id: string;
  from: number;
  to: number;
  dy: number;
  height: number;
}

function ProvidersSection(): JSX.Element {
  const t = useT();
  const [state, setState] = useState<ProvidersState | null>(null);
  const [connect, setConnect] = useState<ConnectInitial | null>(null);
  const [q, setQ] = useState("");
  useEffect(()=>{
    function editRequested(){
      const id=sessionStorage.getItem("nero.editProvider");
      if(!id || !state)return;
      sessionStorage.removeItem("nero.editProvider");
      const provider=state.providers.find(p=>p.id===id);
      if(provider)startEdit(provider);
    }
    editRequested();
    return onAppEvent("settings:section",({section})=>{if(section==="providers")editRequested()});
  },[state]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [oauthCatalogBusy, setOauthCatalogBusy] = useState(false);

  useEffect(() => {
    void providersService.get().then(setState);
    return providersService.subscribe(setState);
  }, []);

  async function remove(id: string): Promise<void> {
    const next = await providersService.remove(id);
    setState(next);
  }

  const [drag, setDrag] = useState<ProviderDrag | null>(null);
  const dragMetaRef = useRef<{
    startY: number;
    tops: number[];
    heights: number[];
  } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  async function commitReorder(from: number, to: number): Promise<void> {
    if (!state) return;
    const visible = state.providers.filter(
      (p) => p.catalogId !== "opencode" && p.id !== "opencode-free-default",
    );
    if (
      from < 0 ||
      to < 0 ||
      from === to ||
      from >= visible.length ||
      to >= visible.length
    )
      return;
    const next = [...visible];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    try {
      const updated = await providersService.reorder(next.map((p) => p.id));
      setState(updated);
    } catch {
      setCatalogError("Не удалось сохранить порядок");
    }
  }

  const startProviderDrag = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, index: number): void => {
      if (event.button !== 0) return;
      const list = listRef.current;
      if (!list) return;
      const rows = Array.from(
        list.querySelectorAll<HTMLElement>("[data-provider-row]"),
      );
      if (rows.length < 2 || index >= rows.length) return;
      const listTop = list.getBoundingClientRect().top;
      const meta = {
        startY: event.clientY,
        tops: rows.map((r) => r.getBoundingClientRect().top - listTop),
        heights: rows.map((r) => r.getBoundingClientRect().height),
      };
      dragMetaRef.current = meta;
      event.preventDefault();
      setDrag({
        id: rows[index].dataset.providerRow ?? "",
        from: index,
        to: index,
        dy: 0,
        height: meta.heights[index],
      });

      let target = index;
      const onMove = (moveEvent: PointerEvent): void => {
        const info = dragMetaRef.current;
        if (!info) return;
        const dy = moveEvent.clientY - info.startY;
        const center = info.tops[index] + info.heights[index] / 2 + dy;
        let next = index;
        for (let i = 0; i < info.tops.length; i++) {
          if (center >= info.tops[i]) next = i;
        }
        target = Math.max(0, Math.min(info.tops.length - 1, next));
        setDrag((current) =>
          current
            ? current.dy === dy && current.to === target
              ? current
              : { ...current, dy, to: target }
            : current,
        );
      };
      const stop = (commit: boolean): void => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKey);
        dragMetaRef.current = null;
        setDrag(null);
        if (commit && target !== index) void commitReorder(index, target);
      };
      const onUp = (): void => stop(true);
      const onCancel = (): void => stop(false);
      const onKey = (keyEvent: KeyboardEvent): void => {
        if (keyEvent.key === "Escape") stop(false);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKey);
    },
    [commitReorder],
  );

  async function startConnectFromCatalog(p: ProviderDef): Promise<void> {
    if (p.id === "openai") {
      setCatalogError(null);
      setOauthCatalogBusy(true);
      try {
        setState(await providersService.chatgpt());
      } catch(error) {
        setCatalogError(error instanceof Error ? error.message : String(error));
      } finally {setOauthCatalogBusy(false)}
      return;
    }
    if (p.id !== "google-antigravity") {
      setConnect({
        catalogId: p.id,
        name: p.name,
        api: p.api,
        baseUrl: p.baseUrl,
        defaultModel: p.models?.[0],
      });
      return;
    }

    setCatalogError(null);
    setOauthCatalogBusy(true);
    try {
      const auth = await providersService.googleOauth();
      if (!auth.accessToken)
        throw new Error("Google OAuth did not return an access token.");
      const availability = await window.api.providers.antigravityQuota(
        auth.accessToken,
      );
      const fallbackModels = (p.models ?? ["gemini-3-flash-agent"]).map(
        (modelId) => ({
          id: modelId,
          label: modelId,
        }),
      );
      const availableModels = availability.models?.length
        ? availability.models
        : fallbackModels;
      const preferredModel = p.models?.find((modelId) =>
        availableModels.some((candidate) => candidate.id === modelId),
      );
      const model =
        preferredModel ?? availableModels[0]?.id ?? "gemini-3-flash-agent";
      const id = `google-antigravity-${Date.now().toString(36)}`;
      await providersService.upsert({
        id,
        catalogId: p.id,
        name: p.name,
        api: p.api,
        baseUrl: p.baseUrl,
        models: availableModels,
        apiKey: auth.accessToken,
        refreshToken: auth.refreshToken,
        expiresAt: auth.expiresIn
          ? Date.now() + auth.expiresIn * 1000
          : undefined,
      });
      const activated = await providersService.setActive({ id, model });
      setState(activated);
    } catch (e) {
      setCatalogError(e instanceof Error ? e.message : String(e));
    } finally {
      setOauthCatalogBusy(false);
    }
  }
  function startConnectCustom(): void {
    setConnect({
      catalogId: "custom",
      name: t("settings.providers.customName"),
      api: "openai",
      baseUrl: "",
    });
  }
  function startEdit(p: ProviderConfig): void {
    const model = p.models[0];
    setConnect({
      editId: p.id,
      models: p.models,
      catalogId: p.catalogId,
      name: p.name,
      api: p.api,
      baseUrl: p.baseUrl,
      defaultModel: model?.id,
      modelLabel: model?.label,
      hasKey: Boolean(p.apiKeyEnc),
    });
  }

  if (!state) return <></>;

  const connectedProviders = state.providers.filter(
    (p) => p.catalogId !== "opencode" && p.id !== "opencode-free-default",
  );

  const customCard: ProviderDef = {
    id: "custom",
    name: t("settings.providers.customName"),
    description: t("settings.providers.customDesc"),
    api: "openai",
    baseUrl: "",
  };
  const byName = new Intl.Collator(document.documentElement.lang || "en", {
    sensitivity: "base",
    numeric: true,
  });
  const catalog = [
    ...KNOWN_PROVIDERS.filter((p) => p.id !== "custom"),
    customCard,
  ].sort((a, b) => byName.compare(a.name, b.name));

  const query = q.trim().toLowerCase();
  const filtered = query
    ? catalog.filter((p) => {
        if (p.id === "custom") return false;
        return (
          p.name.toLowerCase().includes(query) ||
          p.id.toLowerCase().includes(query) ||
          (p.description ?? "").toLowerCase().includes(query)
        );
      })
    : catalog;

  return (
    <>
      <header className="settings__page-header settings__page-header--row">
        <h1 className="settings__page-title">
          {t("settings.providers.title")}
        </h1>
        <div className="settings__provider-search">
          <Search size={14} className="settings__provider-search-icon" />
          <input
            className="settings__provider-search-input"
            type="search"
            placeholder={t("settings.providers.searchPlaceholder")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </header>

      <SectionLabel>{t("settings.providers.connected")}</SectionLabel>
      <div className="settings__group">
        <Card>
          {connectedProviders.length === 0 ? (
            <Row title={t("settings.providers.none")} />
          ) : (
            <div ref={listRef}>
              {connectedProviders.map((p, i) => {
                const active = drag?.from === i;
                const shift = drag
                  ? active
                    ? drag.dy
                    : i > drag.from && i <= drag.to
                      ? -drag.height
                      : i < drag.from && i >= drag.to
                        ? drag.height
                        : 0
                  : 0;
                return (
                  <div
                    key={p.id}
                    data-provider-row={p.id}
                    className={"providerRow" + (active ? " moving" : "")}
                    style={{
                      transform: shift
                        ? "translateY(" + shift + "px)"
                        : undefined,
                    }}
                  >
                    <button
                      className="providerGrip"
                      title="Переместить провайдера"
                      onPointerDown={(e) => startProviderDrag(e, i)}
                      onKeyDown={(e) => {
                        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                          e.preventDefault();
                          void commitReorder(
                            i,
                            i + (e.key === "ArrowUp" ? -1 : 1),
                          );
                        }
                      }}
                    >
                      ⠿
                    </button>
                    {i > 0 && <Divider />}
                    <Row
                      title={p.name}
                      subtitle={t("settings.providers.summary", {
                        api: p.api.toUpperCase(),
                        count: p.models.length,
                        key: p.catalogId === "chatgpt" ? "ChatGPT" : p.apiKeyEnc
                          ? t("settings.providers.keySet")
                          : t("settings.providers.noKey"),
                      })}
                      trailing={
                        <div className="settings__provider-actions">
                          <button
                            type="button"
                            className="settings__provider-action"
                            onClick={() => startEdit(p)}
                          >
                            {t("settings.providers.edit")}
                          </button>
                          <button
                            type="button"
                            className="settings__provider-action settings__provider-action--danger"
                            onClick={() => void remove(p.id)}
                          >
                            {t("settings.providers.delete")}
                          </button>
                        </div>
                      }
                    />
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <SectionLabel>{t("settings.providers.popular")}</SectionLabel>
      {oauthCatalogBusy && <p role="status">Завершите вход в браузере…</p>}
      {catalogError && (
        <div
          className="settings__field-error settings__catalog-error"
          role="alert"
        >
          {catalogError}
        </div>
      )}
      <div className="settings__group">
        <Card>
          {filtered.length === 0 ? (
            <Row
              title={t("settings.providers.nothingFound")}
              subtitle={t("settings.providers.tryAnother")}
            />
          ) : (
            filtered.map((p, i) => (
              <div key={p.id}>
                {i > 0 && <Divider />}
                <ProviderCardRow
                  provider={p}
                  busy={["openai","google-antigravity"].includes(p.id) && oauthCatalogBusy}
                  onConnect={() =>
                    p.id === "custom"
                      ? startConnectCustom()
                      : startConnectFromCatalog(p)
                  }
                />
              </div>
            ))
          )}
        </Card>
      </div>

      {connect && (
        <ConnectDialog
          initial={connect}
          onCancel={() => setConnect(null)}
          onConnected={(s) => {
            setState(s);
            setConnect(null);
          }}
        />
      )}
    </>
  );
}

function ProviderCardRow({
  provider,
  onConnect,
  busy = false,
}: {
  provider: ProviderDef;
  onConnect: () => void | Promise<void>;
  busy?: boolean;
}): JSX.Element {
  const t = useT();
  return (
    <div className="settings__row">
      <div className="settings__row-text">
        <div className="settings__row-title">{provider.name}</div>
        {provider.id === "openai" && <div className="settings__field-hint">{provider.description}</div>}
      </div>
      <div className="settings__row-trailing">
        <button
          className="settings__connect-btn"
          type="button"
          onClick={() => void onConnect()}
          disabled={busy}
        >
          {busy && <Loader2 size={13} className="settings__spin" />}
          {busy ? "Authorizing…" : t("settings.providers.connect")}
        </button>
      </div>
    </div>
  );
}

function ConnectDialog({
  initial,
  onCancel,
  onConnected,
}: {
  initial: ConnectInitial;
  onCancel: () => void;
  onConnected: (s: ProvidersState) => void | Promise<void>;
}): JSX.Element {
  const chatgpt = initial.catalogId === "chatgpt";
  const [accountName,setAccountName]=useState(initial.name);
  const isCustom = initial.catalogId === "custom";
  const isEdit = Boolean(initial.editId);
  const t = useT();
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [extraModels, setExtraModels] = useState<StoredModel[]>(
    initial.models?.slice(1) ?? [],
  );
  const initialModel = initial.defaultModel ?? "";
  const [modelId, setModelId] = useState(initialModel);
  const [label, setLabel] = useState(initial.modelLabel ?? initialModel);
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isGoogleOAuth = initial.catalogId === "google-antigravity";
  const isKiro = initial.catalogId === "kiro" || initial.api === "kiro";
  const [oauthBusy, setOauthBusy] = useState(false);

  const [refreshTokenState, setRefreshTokenState] = useState("");
  const [expiresAtState, setExpiresAtState] = useState<number | undefined>(
    undefined,
  );
  const [providerDataState, setProviderDataState] = useState<
    Record<string, unknown> | undefined
  >(undefined);

  const [kiroUserCode, setKiroUserCode] = useState("");
  const [kiroVerificationUri, setKiroVerificationUri] = useState("");
  const [kiroPolling, setKiroPolling] = useState(false);
  const [kiroCopied, setKiroCopied] = useState(false);
  const [kiroAuthBusy, setKiroAuthBusy] = useState(false);
  const [kiroAutoImportBusy, setKiroAutoImportBusy] = useState(false);
  const [kiroModelsList, setKiroModelsList] = useState<
    Array<{ id: string; label: string }>
  >([]);
  const kiroPollingRef = useRef(false);

  useEffect(() => {
    return () => {
      kiroPollingRef.current = false;
    };
  }, []);

  async function handleGoogleOAuth(): Promise<void> {
    setOauthBusy(true);
    setError(null);
    try {
      const res = (await providersService.googleOauth()) as {
        accessToken?: string;
        refreshToken?: string;
        expiresIn?: number;
      };
      if (res?.accessToken) {
        setApiKey(res.accessToken);
        if (res.refreshToken) {
          setRefreshTokenState(res.refreshToken);
        }
        if (res.expiresIn) {
          setExpiresAtState(Date.now() + res.expiresIn * 1000);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOauthBusy(false);
    }
  }

  async function handleKiroDeviceAuth(): Promise<void> {
    setKiroAuthBusy(true);
    setError(null);
    setKiroUserCode("");
    setKiroVerificationUri("");
    kiroPollingRef.current = false;

    try {
      const res = await providersService.kiroDeviceStart();
      if (!res?.userCode || !res?.deviceCode) {
        throw new Error("Не удалось получить код авторизации AWS SSO");
      }

      setKiroUserCode(res.userCode);
      const targetUrl = res.verificationUriComplete || res.verificationUri;
      setKiroVerificationUri(targetUrl);

      try {
        await navigator.clipboard.writeText(res.userCode);
        setKiroCopied(true);
        setTimeout(() => setKiroCopied(false), 4000);
      } catch {}

      if (targetUrl) {
        window.open(targetUrl, "_blank");
      }

      kiroPollingRef.current = true;
      setKiroPolling(true);
      const startTime = Date.now();
      const maxDuration = (res.expiresIn || 600) * 1000;
      const pollInterval = Math.max((res.interval || 5) * 1000, 3000);

      const pollLoop = async (): Promise<void> => {
        while (kiroPollingRef.current && Date.now() - startTime < maxDuration) {
          await new Promise((r) => setTimeout(r, pollInterval));
          if (!kiroPollingRef.current) break;

          try {
            const pollRes = await providersService.kiroDevicePoll({
              clientId: res.clientId,
              clientSecret: res.clientSecret,
              deviceCode: res.deviceCode,
              region: res.region,
              startUrl: res.startUrl,
            });

            if (pollRes?.success && pollRes.data?.accessToken) {
              setApiKey(pollRes.data.accessToken);
              if (pollRes.data.refreshToken) {
                setRefreshTokenState(pollRes.data.refreshToken);
              }
              if (pollRes.data.expiresIn) {
                setExpiresAtState(Date.now() + pollRes.data.expiresIn * 1000);
              }
              setProviderDataState({
                clientId: pollRes.data.clientId,
                clientSecret: pollRes.data.clientSecret,
                region: pollRes.data.region,
                authMethod: pollRes.data.authMethod,
                profileArn: pollRes.data.profileArn,
                startUrl: pollRes.data.startUrl,
              });

              if (pollRes.data.models && pollRes.data.models.length > 0) {
                setKiroModelsList(pollRes.data.models);
                const preferred =
                  pollRes.data.models.find(
                    (m) =>
                      m.id.includes("claude-sonnet") || m.id.includes("sonnet"),
                  ) || pollRes.data.models[0];
                setModelId(preferred.id);
                setLabel(preferred.label);
              }

              kiroPollingRef.current = false;
              setKiroPolling(false);
              setKiroAuthBusy(false);
              break;
            }

            if (pollRes?.error && !pollRes.pending) {
              setError(pollRes.error);
              kiroPollingRef.current = false;
              setKiroPolling(false);
              setKiroAuthBusy(false);
              break;
            }
          } catch {}
        }
        setKiroPolling(false);
        setKiroAuthBusy(false);
      };

      void pollLoop();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setKiroAuthBusy(false);
      setKiroPolling(false);
    }
  }

  async function handleKiroAutoImport(): Promise<void> {
    setKiroAutoImportBusy(true);
    setError(null);
    try {
      const res = await providersService.kiroAutoImport();
      if (!res.found || !res.data?.accessToken) {
        throw new Error(
          res.error || "Токен не найден в локальном кэше Kiro IDE",
        );
      }

      setApiKey(res.data.accessToken);
      if (res.data.refreshToken) {
        setRefreshTokenState(res.data.refreshToken);
      }
      if (res.data.expiresIn) {
        setExpiresAtState(Date.now() + res.data.expiresIn * 1000);
      }
      setProviderDataState({
        clientId: res.data.clientId,
        clientSecret: res.data.clientSecret,
        region: res.data.region,
        authMethod: res.data.authMethod,
        profileArn: res.data.profileArn,
      });

      if (res.data.models && res.data.models.length > 0) {
        setKiroModelsList(res.data.models);
        const preferred =
          res.data.models.find(
            (m) => m.id.includes("claude-sonnet") || m.id.includes("sonnet"),
          ) || res.data.models[0];
        setModelId(preferred.id);
        setLabel(preferred.label);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setKiroAutoImportBusy(false);
    }
  }

  async function connect(): Promise<void> {
    setError(null);
    if (isCustom && !baseUrl.trim()) {
      setError(t("settings.connect.errBaseUrl"));
      return;
    }
    if (!isEdit && !apiKey.trim()) {
      setError(t("settings.connect.errKey"));
      return;
    }
    if (!modelId.trim()) {
      setError(t("settings.connect.errModel"));
      return;
    }
    setBusy(true);
    try {
      const id =
        initial.editId ?? `${initial.catalogId}-${Date.now().toString(36)}`;
      const savedModels =
        kiroModelsList.length > 0
          ? kiroModelsList
          : [
              {
                ...initial.models?.find((m) => m.id === modelId.trim()),
                id: modelId.trim(),
                label: label.trim() || modelId.trim(),
              },
              ...extraModels.map((m) => ({
                ...m,
                id: m.id.trim(),
                label: m.label.trim() || m.id.trim(),
              })),
            ];
      if (
        savedModels.some((m) => !m.id) ||
        new Set(savedModels.map((m) => m.id)).size !== savedModels.length
      )
        throw Error("Укажите уникальные ID моделей");

      await providersService.upsert({
        id,
        catalogId: initial.catalogId,
        name: chatgpt ? accountName.trim() || initial.name : initial.name,
        api: initial.api,
        baseUrl: baseUrl.trim() || initial.baseUrl,
        models: savedModels,
        apiKey: apiKey.trim() ? apiKey.trim() : undefined,
        refreshToken: refreshTokenState ? refreshTokenState : undefined,
        expiresAt: expiresAtState,
        providerData: providerDataState,
      });
      const activated = await providersService.setActive({
        id,
        model: modelId.trim(),
      });
      await onConnected(activated);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const root = document.getElementById("root");
    const previous = document.activeElement as HTMLElement | null;
    if (root) root.inert = true;
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    }
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("keydown", escape, true);
      if (root) root.inert = false;
      if (previous?.isConnected) previous.focus();
    };
  }, [onCancel]);
  return createPortal(
    <div
      className="settings__modal-backdrop providerOverlay"
      onMouseDown={(e) => {
        e.stopPropagation();
        onCancel();
      }}
    >
      <div
        className="settings__modal settings__modal--connect"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={initial.name}
      >
        <div className="settings__modal-header">
          <div className="settings__modal-title">{initial.name}</div>
          <button
            type="button"
            className="settings__modal-close"
            aria-label={t("mcp.close")}
            onClick={onCancel}
          >
            <X size={22} />
          </button>
        </div>

        <div className="settings__modal-body">
          {isGoogleOAuth && !isEdit && (
            <div className="settings__google-auth-row">
              <RainbowButton
                className="settings__google-auth-button"
                onClick={handleGoogleOAuth}
                disabled={oauthBusy}
                aria-label="Google Auth"
              >
                {oauthBusy ? (
                  <Loader2 size={16} className="settings__spin" />
                ) : (
                  <GoogleIcon size={17} />
                )}
                <span>Google Auth</span>
                {apiKey.trim() && !oauthBusy && (
                  <Check
                    size={14}
                    className="settings__google-auth-check"
                    aria-label="Подключено"
                  />
                )}
              </RainbowButton>
            </div>
          )}

          {isKiro && !isEdit && (
            <div className="settings__kiro-auth-container">
              <div className="settings__kiro-buttons-row">
                <Button
                  variant="primary"
                  className="settings__kiro-btn"
                  onClick={() => void handleKiroDeviceAuth()}
                  disabled={kiroAuthBusy || kiroAutoImportBusy}
                >
                  {kiroAuthBusy ? (
                    <Loader2 size={14} className="settings__spin" />
                  ) : (
                    <Bot size={14} />
                  )}
                  <span>AWS Builder ID (OAuth)</span>
                  {apiKey.trim() && !kiroAuthBusy && (
                    <Check size={14} className="settings__google-auth-check" />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  className="settings__kiro-btn"
                  onClick={() => void handleKiroAutoImport()}
                  disabled={kiroAuthBusy || kiroAutoImportBusy}
                >
                  {kiroAutoImportBusy ? (
                    <Loader2 size={14} className="settings__spin" />
                  ) : (
                    <Download size={14} />
                  )}
                  <span>Авто-импорт из Kiro IDE</span>
                </Button>
              </div>

              {kiroUserCode && (
                <div className="settings__kiro-code-banner">
                  <div className="settings__kiro-code-info">
                    <span>Код подтверждения AWS:</span>
                    <strong className="settings__kiro-code-value">
                      {kiroUserCode}
                    </strong>
                  </div>
                  <div className="settings__kiro-code-actions">
                    <button
                      type="button"
                      className="settings__kiro-copy-btn"
                      onClick={() => {
                        void navigator.clipboard.writeText(kiroUserCode);
                        setKiroCopied(true);
                        setTimeout(() => setKiroCopied(false), 3000);
                      }}
                    >
                      {kiroCopied ? <Check size={13} /> : <Copy size={13} />}
                      <span>{kiroCopied ? "Скопировано!" : "Ко��ировать"}</span>
                    </button>
                    {kiroVerificationUri && (
                      <a
                        href={kiroVerificationUri}
                        target="_blank"
                        rel="noreferrer"
                        className="settings__kiro-link-btn"
                      >
                        <ExternalLink size={13} />
                        <span>Открыть AWS</span>
                      </a>
                    )}
                  </div>
                  {kiroPolling && (
                    <div className="settings__kiro-poll-status">
                      <Loader2 size={12} className="settings__spin" />
                      <span>Ожидание подтверждения в браузере...</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {isCustom && (
            <label className="settings__field-block">
              <span className="settings__field-label">
                {t("settings.connect.baseUrl")}
              </span>
              <input
                className="settings__input settings__input--full settings__input--mono"
                placeholder="https://api.example.com/v1"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                autoFocus
                autoComplete="off"
              />
              <span className="settings__field-hint">
                {t("settings.connect.baseUrlHint")}
              </span>
            </label>
          )}

          {chatgpt ? <label className="settings__field-block">
            <span className="settings__field-label">Название аккаунта ChatGPT</span>
            <input className="settings__input settings__input--full" value={accountName} onChange={e=>setAccountName(e.target.value)} />
          </label> : <label className="settings__field-block">
            <span className="settings__field-label">
              {isKiro ? "Access Token" : t("settings.connect.apiKey")}
            </span>
            <div className="settings__input-wrap">
              <input
                type={showKey ? "text" : "password"}
                className="settings__input settings__input--full settings__input--with-action"
                placeholder={
                  isEdit
                    ? t("settings.connect.apiKeyEdit")
                    : isKiro
                      ? "Токен будет получен автоматически или вставьте вручную"
                      : "sk-…"
                }
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                autoFocus={!isCustom && !isKiro}
                autoComplete="off"
              />
              <button
                type="button"
                className="settings__input-action"
                aria-label={
                  showKey
                    ? t("settings.connect.hide")
                    : t("settings.connect.show")
                }
                data-tip={
                  showKey
                    ? t("settings.connect.hide")
                    : t("settings.connect.show")
                }
                onClick={() => setShowKey((v) => !v)}
              >
                {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </label>}

          {isKiro && kiroModelsList.length > 0 ? (
            <label className="settings__field-block">
              <span className="settings__field-label">
                Доступная модель (из каталога AWS)
              </span>
              <select
                className="settings__input settings__input--full"
                value={modelId}
                onChange={(e) => {
                  const selId = e.target.value;
                  setModelId(selId);
                  const found = kiroModelsList.find((m) => m.id === selId);
                  if (found) setLabel(found.label);
                }}
              >
                {kiroModelsList.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.id})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="settings__field-block">
              <span className="settings__field-label">
                {t("settings.connect.modelId")}
              </span>
              <input
                className="settings__input settings__input--full settings__input--mono"
                placeholder={t("settings.connect.modelIdPlaceholder")}
                value={modelId}
                onChange={(e) => {
                  setModelId(e.target.value);
                  if (!label || label === modelId) setLabel(e.target.value);
                }}
              />
            </label>
          )}

          <label className="settings__field-block">
            <span className="settings__field-label">
              {t("settings.connect.displayName")}
            </span>
            <input
              className="settings__input settings__input--full"
              placeholder={t("settings.connect.namePlaceholder")}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <span className="settings__field-hint">
              {t("settings.connect.displayNameHint")}
            </span>
          </label>

          {!kiroModelsList.length && (
            <div className="modelList">
              {extraModels.map((m, i) => (
                <div
                  key={i}
                  draggable
                  onDragStart={(e) =>
                    e.dataTransfer.setData(
                      "application/x-nero-model",
                      String(i),
                    )
                  }
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const src = e.dataTransfer.getData(
                      "application/x-nero-model",
                    );
                    if (src) setExtraModels(move(extraModels, Number(src), i));
                  }}
                >
                  <span>⠿</span>
                  <input
                    className="settings__input"
                    value={m.id}
                    placeholder="Model ID"
                    onChange={(e) =>
                      setExtraModels(
                        extraModels.map((v, j) =>
                          i === j ? { ...v, id: e.target.value } : v,
                        ),
                      )
                    }
                  />
                  <input
                    className="settings__input"
                    value={m.label}
                    placeholder="Название"
                    onChange={(e) =>
                      setExtraModels(
                        extraModels.map((v, j) =>
                          i === j ? { ...v, label: e.target.value } : v,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    title="Сделать основной"
                    onClick={() => {
                      setModelId(m.id);
                      setLabel(m.label);
                      setExtraModels(
                        extraModels.map((v, j) =>
                          i === j
                            ? {
                                ...initial.models?.find(
                                  (a) => a.id === modelId,
                                ),
                                id: modelId,
                                label,
                              }
                            : v,
                        ),
                      );
                    }}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    title="Удалить модель"
                    onClick={() =>
                      setExtraModels(extraModels.filter((_, j) => i !== j))
                    }
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setExtraModels([...extraModels, { id: "", label: "" }])
                }
              >
                {document.documentElement.lang === "ru"
                  ? "+ Добавить модель"
                  : "+ Add model"}
              </button>
            </div>
          )}
          {error && (
            <div className="settings__field-error" role="alert">
              {error}
            </div>
          )}
        </div>

        <div className="settings__modal-footer">
          <Button
            variant="primary"
            onClick={() => void connect()}
            disabled={busy}
          >
            {busy
              ? isEdit
                ? t("settings.connect.saving")
                : t("settings.connect.connecting")
              : isEdit
                ? t("settings.connect.save")
                : t("settings.connect.connect")}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

interface SkillRow {
  name: string;
  description: string;
  path: string;
  files: number;
}

type McpTransport = "stdio" | "http" | "sse";

interface McpServer {
  id: string;
  name: string;
  transport: McpTransport;
  enabled: boolean;
  command?: string;
  args?: string[];
  url?: string;
}

function SkillsSection({ root }: { root: string | null }): JSX.Element {
  const t = useT();

  const [skills, setSkills] = useState<SkillRow[]>([]);

  const reload = useCallback((): void => {
    void window.api.skills.list(root ?? "").then(setSkills);
  }, [root]);

  useEffect(() => {
    reload();
  }, [reload]);

  async function remove(name: string): Promise<void> {
    const ok = await window.api.skills.remove(root ?? "", name);
    if (ok) {
      reload();
      emitAppEvent("fs:changed", { root: root ?? undefined });
    }
  }

  return (
    <>
      <header className="settings__page-header">
        <h1 className="settings__page-title">{t("settings.nav.skills")}</h1>
        <Manual kind="skill" root={root} reload={reload} />
      </header>

      <SectionLabel>
        {t("settings.skills.installed", { n: String(skills.length) })}
      </SectionLabel>
      <div className="settings__group">
        <Card>
          {skills.length === 0 ? (
            <Row
              title={t("settings.skills.emptyTitle")}
              subtitle={t("settings.skills.emptySub")}
            />
          ) : (
            skills.map((s, i) => (
              <div key={s.name}>
                {i > 0 && <Divider />}
                <div className="settings__row">
                  <div className="settings__skill-icon" aria-hidden="true">
                    <Puzzle
                      size={20}
                      className="settings__skill-img"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="settings__row-text">
                    <div className="settings__row-title">
                      <span className="settings__skill-cmd">/{s.name}</span>
                    </div>
                    <div className="settings__row-subtitle">
                      {s.description}
                    </div>
                  </div>
                  <div className="settings__row-trailing">
                    <button
                      type="button"
                      className="settings__icon-btn"
                      data-tip={t("settings.skills.remove")}
                      aria-label={t("settings.skills.remove")}
                      onClick={() => void remove(s.name)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </Card>
      </div>
    </>
  );
}

function McpSection(): JSX.Element {
  const t = useT();
  const [servers, setServers] = useState<McpServer[] | null>(null);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const reload = useCallback((): void => {
    void window.api.mcp
      .list()
      .then((items) => setServers(items as McpServer[]));
  }, []);

  useEffect(() => {
    reload();
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);

  async function toggleServer(server: McpServer): Promise<void> {
    if (switchingId) return;
    setSwitchingId(server.id);
    try {
      const items = await window.api.mcp.setEnabled(server.id, !server.enabled);
      setServers(items as McpServer[]);
    } finally {
      setSwitchingId(null);
    }
  }

  return (
    <>
      <header className="settings__page-header">
        <h1 className="settings__page-title">{t("mcp.title")}</h1>
        <Manual kind="mcp" reload={reload} />
      </header>

      <SectionLabel>
        {t("settings.mcp.connected", { n: String(servers?.length ?? 0) })}
      </SectionLabel>
      <div className="settings__group">
        <Card>
          {servers === null ? (
            <Row title={t("mcp.loading")} />
          ) : servers.length === 0 ? (
            <Row
              title={t("mcp.emptyTitle")}
              subtitle={t("settings.mcp.emptySub")}
            />
          ) : (
            servers.map((server, index) => (
              <div key={server.id}>
                {index > 0 && <Divider />}
                <div className="settings__row settings__mcp-row">
                  <PlugZap
                    size={20}
                    className="settings__mcp-favicon"
                    aria-hidden="true"
                  />
                  <div className="settings__row-text">
                    <div className="settings__mcp-title-line">
                      <span className="settings__row-title">{server.name}</span>
                    </div>
                    <div className="settings__row-subtitle settings__mcp-address">
                      {describeMcp(server)}
                    </div>
                  </div>
                  <div className="settings__row-trailing">
                    <button
                      className="settings__provider-action"
                      onClick={async () => {
                        if (confirm("Удалить " + server.name + "?")) {
                          await window.api.mcp.remove(server.id);
                          reload();
                        }
                      }}
                    >
                      {t("settings.providers.delete")}
                    </button>
                    <div className="settings__mcp-switch">
                      <Toggle
                        checked={server.enabled}
                        onChange={() => void toggleServer(server)}
                        disabled={switchingId === server.id}
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </Card>
      </div>
    </>
  );
}

function describeMcp(server: McpServer): string {
  if (server.transport === "stdio") {
    return (
      [server.command, ...(server.args ?? [])].filter(Boolean).join(" ") ||
      "stdio"
    );
  }
  return server.url ?? server.transport.toUpperCase();
}

function AppearanceSection(): JSX.Element {
  const t = useT();
  const [themeId, setThemeId] = useState<string>(getThemeId());
  const [sounds, setSounds] = useState<boolean>(getSoundsEnabled());

  useEffect(() => {
    const refresh = (): void => {
      setThemeId(getThemeId());
      setSounds(getSoundsEnabled());
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  function update(next: string): void {
    setThemeId(next);
    applyThemeId(next);
    const def = getThemeDef(next);
    void window.api.settings.setGeneral({ themeId: next, theme: def.base });
  }

  function updateSounds(next: boolean): void {
    setSounds(next);
    setSoundsEnabled(next);
  }

  const options = [
    ...THEMES.filter((th) => th.base === "dark").map((th) => ({
      value: th.id,
      label: `${th.name}`,
    })),
    ...THEMES.filter((th) => th.base === "light").map((th) => ({
      value: th.id,
      label: `${th.name}`,
    })),
  ];

  return (
    <>
      <header className="settings__page-header">
        <h1 className="settings__page-title">
          {t("settings.appearance.title")}
        </h1>
      </header>

      <SectionLabel>{t("settings.appearance.theme")}</SectionLabel>
      <div className="settings__group">
        <Card>
          <Row
            title={t("settings.appearance.theme")}
            subtitle={t("settings.appearance.themeSub")}
            trailing={
              <Select
                value={themeId}
                options={options}
                onChange={(v) => update(v)}
                onPreview={(v) => applyThemeId(v, false)}
              />
            }
          />
          <Divider />
          <Row
            title={t("settings.appearance.sound")}
            subtitle={t("settings.appearance.soundSub")}
            trailing={<Toggle checked={sounds} onChange={updateSounds} />}
          />
        </Card>
      </div>
    </>
  );
}

function Card({ children }: { children: React.ReactNode }): JSX.Element {
  return <div className="settings__card">{children}</div>;
}

function Divider(): JSX.Element {
  return <div className="settings__row-divider" />;
}

function Row({
  title,
  subtitle,
  trailing,
}: {
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
}): JSX.Element {
  return (
    <div className="settings__row">
      <div className="settings__row-text">
        <div className="settings__row-title">{title}</div>
        {subtitle && <div className="settings__row-subtitle">{subtitle}</div>}
      </div>
      {trailing && <div className="settings__row-trailing">{trailing}</div>}
    </div>
  );
}

function RowInput({
  label,
  value,
  onChange,
  placeholder,
  hint,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
  type?: "text" | "password" | "url";
}): JSX.Element {
  return (
    <div className="settings__row settings__row--input">
      <div className="settings__row-text">
        <div className="settings__row-title">{label}</div>
        {hint && <div className="settings__row-subtitle">{hint}</div>}
      </div>
      <input
        className="settings__input"
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
      />
    </div>
  );
}

function SectionLabel({
  children,
}: {
  children: React.ReactNode;
}): JSX.Element {
  return <div className="settings__section-label">{children}</div>;
}

function Toggle({
  checked,
  onChange,
  disabled = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`settings__toggle${checked ? " settings__toggle--on" : ""}`}
      onClick={() => onChange(!checked)}
      disabled={disabled}
    >
      <span className="settings__toggle-thumb" />
    </button>
  );
}

function Button({
  variant = "ghost",
  className,
  children,
  onClick,
  disabled = false,
}: {
  variant?: "ghost" | "primary";
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}): JSX.Element {
  return (
    <button
      type="button"
      className={`settings__btn settings__btn--${variant}${className ? ` ${className}` : ""}`}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

function Select<T extends string>({
  value,
  options,
  onChange,
  onPreview,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  onPreview?: (v: T) => void;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const committedRef = useRef<T>(value);
  const [pos, setPos] = useState<{
    top?: number;
    bottom?: number;
    right: number;
    minWidth: number;
  }>({
    top: 0,
    bottom: undefined,
    right: 0,
    minWidth: 240,
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);
  const isAgentWindow = useContext(SettingsHostContext) === "agent";

  function reposition(): void {
    const t = triggerRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const gap = 4;
    const maxMenuHeight = isAgentWindow ? 147 : 196;
    const estimatedMenuHeight = Math.min(
      maxMenuHeight,
      options.length * 26 + 4,
    );
    const spaceBelow = window.innerHeight - r.bottom;
    const openUp = spaceBelow < estimatedMenuHeight + gap && r.top > spaceBelow;
    setPos({
      top: openUp ? undefined : r.bottom + gap,
      bottom: openUp ? window.innerHeight - r.top + gap : undefined,
      right: window.innerWidth - r.right,
      minWidth: isAgentWindow ? r.width : Math.max(r.width, 240),
    });
  }

  useEffect(() => {
    if (!open) return;
    committedRef.current = value;
    reposition();
    function onDown(e: MouseEvent): void {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      onPreview?.(committedRef.current);
      setOpen(false);
    }
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") {
        onPreview?.(committedRef.current);
        setOpen(false);
      }
    }
    function onResize(): void {
      reposition();
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
    };
  }, [open]);

  return (
    <div className="settings__select-wrap">
      <button
        ref={triggerRef}
        type="button"
        className="settings__select-trigger"
        onClick={() => {
          if (open) onPreview?.(committedRef.current);
          else reposition();
          setOpen((v) => !v);
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="settings__select-value">{current?.label ?? ""}</span>
        <ChevronDown
          size={14}
          className={`settings__select-chevron${open ? " settings__select-chevron--open" : ""}`}
        />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className={`settings__select-menu${isAgentWindow ? " settings__select-menu--agent" : ""}${pos.bottom !== undefined ? " settings__select-menu--up" : ""}`}
            role="listbox"
            style={{
              top: pos.top,
              bottom: pos.bottom,
              right: pos.right,
              minWidth: pos.minWidth,
            }}
          >
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={o.value === value}
                className={`settings__select-option${o.value === value ? " settings__select-option--selected" : ""}`}
                onMouseEnter={() => onPreview?.(o.value)}
                onFocus={() => onPreview?.(o.value)}
                onClick={() => {
                  committedRef.current = o.value;
                  onChange(o.value);
                  setOpen(false);
                }}
              >
                <span className="settings__select-option-label">{o.label}</span>
                {o.value === value && <Check size={14} />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
