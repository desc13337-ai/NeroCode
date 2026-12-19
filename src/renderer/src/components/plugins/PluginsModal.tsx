import React, {
  memo,
  useCallback,
  useState,
  useEffect,
  useMemo,
  useRef,
} from "react";
import {
  X,
  Search,
  ChevronDown,
  ChevronLeft,
  Store,
  Sparkles,
  RotateCw,
  CheckCircle2,
  AlertTriangle,
  Shield,
  Check,
  Download,
  ExternalLink,
  Plus,
  MessageCircle,
} from "../icons/lucide";
import { PluginIcon } from "../icons/PluginIcon";
import { usePlugins } from "../../state/PluginContext";
import type { InstalledPlugin, StorePlugin } from "../../state/PluginContext";
import { useApp } from "../../state/AppContext";
import { useI18n } from "../../i18n";
import { emit as emitAppEvent } from "../../lib/appEvents";
import { pluginCopy, fillPluginCopy } from "./pluginI18n";
import {
  fillPluginMetadataCopy,
  pluginMetadataCopy,
} from "./pluginMetadataI18n";
import {
  descriptionForSelectedLanguage,
  descriptionLanguageTag,
  resolveSelectedPluginLocale,
} from "./pluginLocale";
import "./PluginsModal.css";

const RoundedChatIcon = MessageCircle;

type MarketplaceSource = "crabcode" | "community";

function MarketplaceSourceTabs({
  value,
  onChange,
}: {
  value: MarketplaceSource;
  onChange: (source: MarketplaceSource) => void;
}): JSX.Element {
  const { lang } = useI18n();
  const copy = pluginCopy(lang);
  const selectWithKeyboard = (
    event: React.KeyboardEvent<HTMLButtonElement>,
  ): void => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    onChange(value === "crabcode" ? "community" : "crabcode");
  };

  return (
    <div
      className="plugins-marketplace-source-tabs"
      role="tablist"
      aria-label="Plugin source"
    >
      <button
        type="button"
        role="tab"
        aria-selected={value === "crabcode"}
        tabIndex={value === "crabcode" ? 0 : -1}
        className={value === "crabcode" ? "active" : ""}
        onClick={() => onChange("crabcode")}
        onKeyDown={selectWithKeyboard}
      >
        NeroCode
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={value === "community"}
        tabIndex={value === "community" ? 0 : -1}
        className={value === "community" ? "active" : ""}
        onClick={() => onChange("community")}
        onKeyDown={selectWithKeyboard}
      >
        {copy.community}
      </button>
    </div>
  );
}

function useModalExit(onClose: () => void): {
  closing: boolean;
  requestClose: (afterClose?: () => void) => void;
} {
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const requestClose = useCallback(
    (afterClose?: () => void): void => {
      if (closeTimerRef.current !== null) return;
      setClosing(true);
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        onClose();
        afterClose?.();
      }, 180);
    },
    [onClose],
  );

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  return { closing, requestClose };
}

interface MarketItem {
  id: string;
  installName: string;
  name: string;
  version: string;
  author: string;
  description: string;
  source: MarketplaceSource;
  repoUrl: string;
  category?: string;
  downloads?: string;
  includes?: string[];
  icon?: string;
}

 
const GITHUB_BASE = ["https:", "", "github.com"].join("/");

 
function describeComponents(
  components: Record<string, number | boolean> | undefined,
  lang: import("../../i18n/translations").Lang,
): string[] {
  if (!components) return [];
  const labels = pluginMetadataCopy(lang).components;
  const out: string[] = [];
  for (const [key, label] of Object.entries(labels)) {
    const value = components[key];
    if (typeof value === "number" && value > 0) out.push(`${value} ${label}`);
    else if (value === true) out.push(label);
  }
  return out;
}

function toMarketItem(
  plugin: StorePlugin,
  lang: import("../../i18n/translations").Lang,
): MarketItem {
  const localized = resolveSelectedPluginLocale(plugin.localizations, lang);
  const repoUrl =
    plugin.repoUrl || (plugin.repo ? GITHUB_BASE + "/" + plugin.repo : "");
  return {
    id: plugin.id || plugin.installId || plugin.name,
    installName: plugin.name,
    name: localized?.displayName || plugin.displayName || plugin.name,
    version: plugin.version || "1.0.0",
    author: plugin.author || "Community Contributor",
    description: descriptionForSelectedLanguage(
      localized?.description,
      plugin.description,
      lang,
      plugin.localizations,
    ),
    source:
      String(plugin.source || "community").toLowerCase() === "crabcode"
        ? "crabcode"
        : "community",
    repoUrl,
    category: plugin.category || "General",
    downloads: String(plugin.installs ?? 0),
    includes: describeComponents(plugin.components, lang),
  };
}

function getMarketplaceSuggestions(item: MarketItem): string[] {
  return [
    `What can ${item.name} help me with?`,
    `Show me how to get started with ${item.name}`,
    `Use ${item.name} in my current project`,
    `Give me an example workflow for ${item.name}`,
  ];
}

function buildMarketplaceAgentRequest(
  item: MarketItem,
  request: string,
): string {
  const identity = JSON.stringify({
    id: item.id,
    name: item.installName,
    source: item.source,
  });
  return [
    "# Plugin store context",
    `Selected plugin: ${identity}`,
    `User request: ${request}`,
    `Call plugin_store with action="details" and plugin=${JSON.stringify(item.installName)} to read current store details before answering.`,
    'Use plugin_store with action="install" only when the user explicitly asks to install it.',
  ].join("\n");
}

function MarketplacePluginIcon({ item }: { item: MarketItem }): JSX.Element {
  return (
    <div className="market-plugin-icon" aria-hidden="true" title={item.name}>
      <PluginIcon size={32} strokeWidth={0.9} />
    </div>
  );
}

export const PluginsMarketModal = memo(function PluginsMarketModal({
  onClose,
}: {
  onClose: () => void;
}): JSX.Element {
  const { closing, requestClose } = useModalExit(onClose);
  const { plugins, searchStore, installFromStore } = usePlugins();
  const { sendMessage } = useApp();
  const { lang } = useI18n();
  const copy = useMemo(() => pluginCopy(lang), [lang]);
  const metadataCopy = useMemo(() => pluginMetadataCopy(lang), [lang]);
  const [searchQuery, setSearchQuery] = useState("");
  const [marketplaceSource, setMarketplaceSource] =
    useState<MarketplaceSource>("crabcode");
  const [items, setItems] = useState<MarketItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<MarketItem | null>(null);
  const [marketError, setMarketError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    setLoading(true);

    const refresh = async () => {
      try {
        const result = await searchStore({source:marketplaceSource});
        if (!isMounted) return;
        setItems(result.plugins.map((plugin) => toMarketItem(plugin, lang)));
        setMarketError(result.error ?? null);
      } catch (loadError) {
        if (!isMounted) return;
        setItems([]);
        setMarketError(
          loadError instanceof Error
            ? loadError.message
            : "Could not reach the plugin store.",
        );
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    void refresh();
    const timer=marketplaceSource==="community"?window.setInterval(refresh,180000):undefined;
    window.addEventListener("online",refresh);
    return () => {
      isMounted = false;
      window.clearInterval(timer);
      window.removeEventListener("online",refresh);
    };
  }, [lang, searchStore,marketplaceSource]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      if (selectedItem) {
        setSelectedItem(null);
        return;
      }
      requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestClose, selectedItem]);

  const filteredMarketItems = useMemo(
    () =>
      items.filter((item) => {
        if (item.source !== marketplaceSource) return false;
        if (!searchQuery.trim()) return true;

        const query = searchQuery.toLowerCase().trim();
        return (
          item.name.toLowerCase().includes(query) ||
          item.description.toLowerCase().includes(query) ||
          (item.category?.toLowerCase().includes(query) ?? false)
        );
      }),
    [items, marketplaceSource, searchQuery],
  );

  const isInstalled = useCallback(
    (item: MarketItem): boolean =>
      plugins.some(
        (plugin) =>
          plugin.name === item.installName ||
          plugin.id === item.installName ||
          plugin.id.startsWith(`${item.installName}@`),
      ),
    [plugins],
  );

  const installMarketItem = useCallback(
    async (item: MarketItem): Promise<void> => {
      if (installingId) return;
      setInstallingId(item.id);
      setMarketError(null);
      try {
        const result = await installFromStore(item.installName);
        if (!result.ok || result.verified !== true) {
          setMarketError(
            result.error ||
              fillPluginCopy(copy.installFailed, { name: item.name }),
          );
        }
      } catch (installError) {
        setMarketError(
          installError instanceof Error
            ? installError.message
            : `Could not install ${item.name}.`,
        );
      } finally {
        setInstallingId(null);
      }
    },
    [installFromStore, installingId],
  );

  const selectedIsInstalled = selectedItem ? isInstalled(selectedItem) : false;
  const selectedSuggestions = selectedItem
    ? getMarketplaceSuggestions(selectedItem)
    : [];

  return (
    <div
      className={`plugins-modal-backdrop${closing ? " plugins-modal-backdrop--closing" : ""}`}
      onMouseDown={() => requestClose()}
    >
      <div
        className={`plugins-modal plugins-market-modal${closing ? " plugins-modal--closing" : ""}`}
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Market"
      >
        <div className="plugins-modal-header plugins-market-modal-header">
          <div className="plugins-market-title-group">
            <h2 className="plugins-modal-title">{copy.marketTitle}</h2>
          </div>
          <button
            type="button"
            className="plugins-modal-close"
            onClick={() => requestClose()}
            aria-label="Close"
            title="Close (Esc)"
          >
            <X size={19} strokeWidth={2.6} />
          </button>
        </div>

        <div className="plugins-modal-body">
          <div className="plugins-marketplace">
            <div className="plugins-marketplace-search">
              <Search size={17} strokeWidth={1.9} aria-hidden="true" />
              <input
                type="text"
                placeholder={copy.search}
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                aria-label="Search plugins"
                autoFocus
              />
              {searchQuery && (
                <button
                  type="button"
                  className="plugins-marketplace-search-clear"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                >
                  <X size={19} strokeWidth={2.6} />
                </button>
              )}
            </div>

            <div className="plugins-marketplace-toolbar">
              <MarketplaceSourceTabs
                value={marketplaceSource}
                onChange={setMarketplaceSource}
              />
            </div>

            {marketError && (
              <div className="plugins-market-error" role="alert">
                <AlertTriangle size={15} aria-hidden="true" />
                <span>{marketError}</span>
                <button
                  type="button"
                  onClick={() => setMarketError(null)}
                  aria-label="Dismiss error"
                >
                  <X size={15} />
                </button>
              </div>
            )}

            <div className="market-plugin-grid">
              {loading ? (
                <div className="plugins-empty-hero market-plugin-grid__state">
                  <RotateCw size={28} className="spin-icon" />
                  <p>{copy.fetching}</p>
                </div>
              ) : filteredMarketItems.length === 0 ? (
                <div className="plugins-empty-hero market-plugin-grid__state">
                  <Search size={32} />
                  <h3>{copy.noMarket}</h3>
                  <p className="plugins-hero-subtext">
                    Check back later or try adjusting your search filters.
                  </p>
                </div>
              ) : (
                filteredMarketItems.map((item) => {
                  const itemInstalled = isInstalled(item);
                  const itemInstalling = installingId === item.id;
                  return (
                    <article
                      key={item.id}
                      className="market-plugin-card"
                      role="button"
                      tabIndex={0}
                      aria-label={`Open details for ${item.name}`}
                      onClick={() => setSelectedItem(item)}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedItem(item);
                        }
                      }}
                    >
                      <div className="market-plugin-card__top">
                        <MarketplacePluginIcon item={item} />
                        <div className="market-plugin-card__copy">
                          <h3>{item.name}</h3>
                          <div className="market-plugin-card__meta">
                            <span>{item.author || "Community"}</span>
                            <span aria-hidden="true">вЂў</span>
                            <span>
                              {item.downloads || "0"} {copy.downloads}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`market-plugin-card__install${itemInstalled ? " installed" : ""}`}
                          disabled={itemInstalled || itemInstalling}
                          onClick={(event) => {
                            event.stopPropagation();
                            void installMarketItem(item);
                          }}
                          aria-label={
                            itemInstalled
                              ? `${item.name}: ${copy.installed}`
                              : `${copy.install}: ${item.name}`
                          }
                          title={itemInstalled ? copy.installed : copy.install}
                        >
                          {itemInstalling ? (
                            <RotateCw size={18} className="spin-icon" />
                          ) : itemInstalled ? (
                            <Check size={19} />
                          ) : (
                            <Plus size={20} />
                          )}
                        </button>
                      </div>
                      <p
                        className="market-plugin-card__description"
                        lang={descriptionLanguageTag(item.description, lang)}
                      >
                        {item.description || metadataCopy.noDescription}
                      </p>
                    </article>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {selectedItem && (
          <div className="market-plugin-details-layer">
            <section
              className="market-plugin-details"
              aria-labelledby="market-plugin-details-title"
            >
              <div className="market-plugin-details__toolbar">
                <button
                  type="button"
                  className="market-plugin-details__back"
                  onClick={() => setSelectedItem(null)}
                  aria-label={copy.back}
                  title={copy.back}
                >
                  <ChevronLeft size={18} />
                </button>

                <div className="market-plugin-details__actions">
                  <button
                    type="button"
                    className={`market-plugin-details__install${selectedIsInstalled ? " installed" : ""}`}
                    disabled={
                      selectedIsInstalled || installingId === selectedItem.id
                    }
                    onClick={() => void installMarketItem(selectedItem)}
                  >
                    {installingId === selectedItem.id ? (
                      <>
                        <RotateCw size={16} className="spin-icon" />{" "}
                        {copy.installing}
                      </>
                    ) : selectedIsInstalled ? (
                      <>
                        <Check size={16} /> {copy.installed}
                      </>
                    ) : (
                      <>
                        <Download size={16} /> {copy.install}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <header className="market-plugin-details__heading">
                <h3 id="market-plugin-details-title">{selectedItem.name}</h3>
                <p>by {selectedItem.author || "Community Contributor"}</p>
                {selectedItem.repoUrl && (
                  <a
                    className="market-plugin-details__repo"
                    href={selectedItem.repoUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span>{copy.repository}</span>
                    <ExternalLink size={13} />
                  </a>
                )}
              </header>

            {marketError && (
                <div className="plugins-market-error" role="alert">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>{marketError}</span>
                </div>
              )}

              <p
                className="market-plugin-details__description"
                lang={descriptionLanguageTag(selectedItem.description, lang)}
              >
                {selectedItem.description || metadataCopy.noDescription}
              </p>

              <section className="market-plugin-details__try">
                <h4>{copy.tryAsking}</h4>
                <div className="market-plugin-details__suggestions">
                  {selectedSuggestions.map((suggestion, index) => (
                    <button
                      key={`${suggestion}-${index}`}
                      type="button"
                      onClick={() => {
                        const display = `/market:${selectedItem.name}\n${suggestion}`;
                        requestClose();
                        sendMessage(
                          display,
                          undefined,
                          buildMarketplaceAgentRequest(
                            selectedItem,
                            suggestion,
                          ),
                        );
                      }}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </section>

              {!!selectedItem.includes?.length && (
                <div className="market-plugin-details__permission-note">
                  <span>{copy.includes}</span>
                  <div className="market-plugin-details__permissions">
                    {selectedItem.includes.map((entry) => (
                      <code key={entry}>{entry}</code>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
});

export const PluginsModal = memo(function PluginsModal({
  onClose,
  onBrowse,
}: {
  onClose: () => void;
  onBrowse: () => void;
}): JSX.Element {
  const { closing, requestClose } = useModalExit(onClose);
  const { sendMessage } = useApp();
  const { lang } = useI18n();
  const copy = useMemo(() => pluginCopy(lang), [lang]);
  const metadataCopy = useMemo(() => pluginMetadataCopy(lang), [lang]);
  const { plugins, loading, setPluginEnabled } = usePlugins();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const addRef = useRef<HTMLDivElement>(null);
  const selected = plugins.find((plugin) => plugin.id === selectedId) ?? null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      if (showAdd) setShowAdd(false);
      else if (selectedId) setSelectedId(null);
      else if (showSearch) {
        setQuery("");
        setShowSearch(false);
      } else requestClose();
    };
    const onOutside = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (showAdd && addRef.current && !addRef.current.contains(target)) {
        setShowAdd(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onOutside);
    };
  }, [requestClose, selectedId, showAdd, showSearch]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return plugins;
    return plugins.filter((plugin) =>
      [
        plugin.displayName,
        plugin.name,
        plugin.author,
        plugin.description ?? "",
        ...plugin.commands.map(
          (command) => `${command.qualifiedName} ${command.description}`,
        ),
      ]
        .join(" ")
        .toLowerCase()
        .includes(normalized),
    );
  }, [plugins, query]);

  const commands = selected ? [...selected.commands, ...selected.skills] : [];

  const formatDate = (value: string | null): string => {
    if (!value) return copy.unknown;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return copy.unknown;
    return new Intl.DateTimeFormat(lang, {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(parsed);
  };

  const closeSearch = (): void => {
    setQuery("");
    setShowSearch(false);
  };

  return (
    <div
      className={`plugins-modal-backdrop${closing ? " plugins-modal-backdrop--closing" : ""}`}
      onMouseDown={() => requestClose()}
    >
      <div
        className={`plugins-modal plugins-manager-modal${closing ? " plugins-modal--closing" : ""}`}
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={copy.title}
      >
        {selected ? (
          <>
            <header className="plugins-modal-header plugins-detail-header">
              <button
                type="button"
                className="plugins-detail-back"
                onClick={() => setSelectedId(null)}
                aria-label={copy.back}
                title={copy.back}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                className="plugins-modal-close"
                onClick={() => requestClose()}
                aria-label={copy.close}
              >
                <X size={19} />
              </button>
            </header>

            <div className="plugins-detail-scroll">
              <section className="plugins-detail-hero">
                <div className="plugins-detail-title">
                  <div className="plugins-detail-plugin-heading">
                    <span
                      className="plugins-detail-plugin-icon"
                      aria-hidden="true"
                    >
                      <PluginIcon size={28} strokeWidth={0.9} />
                    </span>
                    <div className="plugins-detail-plugin-name">
                      <h2>{selected.displayName}</h2>
                      {selected.displayName !== selected.name && (
                        <code>{selected.name}</code>
                      )}
                    </div>
                  </div>
                  <div className="plugins-detail-actions">
                    <label
                      className="plugin-switch"
                      title={selected.enabled ? copy.disable : copy.enable}
                    >
                      <input
                        type="checkbox"
                        checked={selected.enabled}
                        onChange={() =>
                          void setPluginEnabled(selected.id, !selected.enabled)
                        }
                      />
                      <span className="slider round" />
                    </label>
                  </div>
                </div>

                <div className="plugins-detail-meta">
                  <div>
                    <span>{copy.source}</span>
                    <strong>
                      {selected.local
                        ? copy.local
                        : `${copy.market} (${selected.marketplace?.replace(/^crabcode$/i,"NeroCode") || "NeroCode"})`}
                    </strong>
                  </div>
                  <div>
                    <span>{copy.author}</span>
                    <strong>{selected.author || copy.unknown}</strong>
                  </div>
                  <div>
                    <span>{copy.updated}</span>
                    <strong>{formatDate(selected.updatedAt)}</strong>
                  </div>
                </div>
                <div className="plugins-description">
                  <span>{copy.description}</span>
                  <p lang={descriptionLanguageTag(selected.description, lang)}>
                    {selected.description || copy.unknown}
                  </p>
                </div>
              </section>

              <section className="plugins-detail-components plugins-detail-command-list">
                {commands.length > 0 ? (
                  commands.map((command) => (
                    <button
                      type="button"
                      className="plugins-command-row"
                      key={`${command.origin}:${command.qualifiedName}`}
                      onClick={() =>
                        requestClose(() =>
                          emitAppEvent("composer:insert", {
                            text: `/${command.qualifiedName} `,
                          }),
                        )
                      }
                    >
                      <strong>/{command.qualifiedName}</strong>
                      <span
                        lang={descriptionLanguageTag(command.description, lang)}
                      >
                        {command.description ||
                          fillPluginMetadataCopy(metadataCopy.runWithPlugin, {
                            command: `/${command.qualifiedName}`,
                          })}
                      </span>
                    </button>
                  ))
                ) : (
                  <p className="plugins-empty">{copy.noCommands}</p>
                )}
              </section>
            </div>
          </>
        ) : (
          <>
            <header className="plugins-modal-header plugins-manager-header">
              <h2 className="plugins-modal-title">{copy.title}</h2>
              <div className="plugins-header-right">
                {showSearch ? (
                  <div className="plugins-search-wrapper plugins-manager-search">
                    <Search size={17} className="plugins-search-icon" />
                    <input
                      className="plugins-search-input"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={copy.search}
                      aria-label={copy.search}
                      autoFocus
                    />
                    <button
                      type="button"
                      className="plugins-search-clear"
                      onClick={closeSearch}
                      aria-label={copy.close}
                    >
                      <X size={18} />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="plugins-icon-btn-header"
                    onClick={() => setShowSearch(true)}
                    aria-label={copy.search}
                    title={copy.search}
                  >
                    <Search size={20} />
                  </button>
                )}

                <button
                  type="button"
                  className="plugins-pill-btn plugins-browse-trigger"
                  onClick={() => requestClose(onBrowse)}
                >
                  {copy.browse}
                </button>

                <div className="plugins-add-dropdown-container" ref={addRef}>
                  <button
                    type="button"
                    className={`plugins-pill-btn plugins-add-trigger${showAdd ? " active" : ""}`}
                    onClick={() => setShowAdd((value) => !value)}
                    aria-haspopup="menu"
                    aria-expanded={showAdd}
                  >
                    {copy.add}
                    <ChevronDown size={16} />
                  </button>
                  {showAdd && (
                    <div className="plugins-add-menu" role="menu">
                      <button
                        type="button"
                        className="plugins-menu-item"
                        onClick={() =>
                          requestClose(() => sendMessage("/plugin-creator"))
                        }
                      >
                        <RoundedChatIcon size={15} /> {copy.createWithAi}
                      </button>
                      <button
                        type="button"
                        className="plugins-menu-item"
                        onClick={() => requestClose(onBrowse)}
                      >
                        <Store size={15} /> {copy.addMarketplace}
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="plugins-modal-close"
                  onClick={() => requestClose()}
                  aria-label={copy.close}
                >
                  <X size={19} />
                </button>
              </div>
            </header>

            <div className="plugins-installed-body">
              {loading ? (
                <div className="plugins-empty-canvas" />
              ) : plugins.length === 0 ? (
                <div className="plugins-empty-hero">
                  <span
                    className="plugins-shared-plugin-icon"
                    aria-hidden="true"
                  >
                    <PluginIcon size={36} strokeWidth={0.9} />
                  </span>
                  <h3>{copy.noPlugins}</h3>
                  <p>{copy.noPluginsBody}</p>
                  <button
                    type="button"
                    className="plugins-browse-btn"
                    onClick={() => requestClose(onBrowse)}
                  >
                    {copy.browse}
                  </button>
                </div>
              ) : filtered.length === 0 ? (
                <div className="plugins-empty-hero">
                  <Search size={30} />
                  <h3>{copy.noMatches}</h3>
                  <button
                    type="button"
                    className="plugins-browse-btn"
                    onClick={() => setQuery("")}
                  >
                    {copy.clearSearch}
                  </button>
                </div>
              ) : (
                <div className="plugins-installed-table">
                  <div className="plugins-installed-head">
                    <span>{copy.plugin}</span>
                    <span>{copy.author}</span>
                    <span>{copy.commands}</span>
                    <span>{copy.updated}</span>
                  </div>
                  {filtered.map((plugin) => (
                    <button
                      type="button"
                      className={`plugins-installed-row${plugin.enabled ? "" : " disabled"}`}
                      key={plugin.id}
                      onClick={() => setSelectedId(plugin.id)}
                    >
                      <span className="plugins-installed-name">
                        <span
                          className="plugins-row-plugin-icon"
                          aria-hidden="true"
                        >
                          <PluginIcon size={18} strokeWidth={0.9} />
                        </span>
                        <strong>{plugin.displayName}</strong>
                      </span>
                      <span>{plugin.author || copy.unknown}</span>
                      <span>
                        {plugin.commands.length + plugin.skills.length}
                      </span>
                      <span>{formatDate(plugin.updatedAt)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
});
