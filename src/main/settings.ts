import { BrowserWindow, type IpcMain } from "electron";
import { handleIpc } from "./ipcHelper";
import Store from "electron-store";
import { scanPlugins } from "./plugins";
import { normalizePersonalizePrompt } from "../shared/personalize";

export type ShellKind =
  "auto" | "cmd" | "powershell" | "pwsh" | "bash" | "zsh" | "gitbash";

export type UiLang =
  "en" | "zh" | "hi" | "es" | "fr" | "ar" | "bn" | "pt" | "ru" | "id";

export type UiTheme = "dark" | "light";

export type PanelLayout = "files-left" | "chat-left";

export interface GeneralSettings {
  language: UiLang;
  theme: UiTheme;
  themeId: string;
  defaultShell: ShellKind;
  enterToSend: boolean;
  autosave: boolean;
  restoreOnStart: boolean;
  autoUpdate: boolean;
  telemetry: boolean;
  terminalAutoScroll: boolean;
  richFileIcons: boolean;
  panelLayout: PanelLayout;
  pluginDebugMode: boolean;
  personalizePrompt: string;
    autoContinue: boolean;
    strictPlan: boolean;
    quietAgent: boolean;
    collapseWork: boolean;
}

const DEFAULTS: GeneralSettings = {
  language: "en",
  theme: "dark",
  themeId: "crab-dark",
  defaultShell: "auto",
  enterToSend: true,
  autosave: true,
  restoreOnStart: true,
  autoUpdate: true,
  telemetry: false,
  terminalAutoScroll: true,
  richFileIcons: true,
  panelLayout: "files-left",
  pluginDebugMode: false,
  personalizePrompt: "",
  autoContinue: true,
  strictPlan: true,
  quietAgent: true,
  collapseWork: true,
};

const store = new Store<{ general: GeneralSettings }>({
  name: "sreda-general",
  defaults: { general: DEFAULTS },
});

const storedGeneral = store.get("general");
let cached: GeneralSettings = {
  ...DEFAULTS,
  ...storedGeneral,
  autosave: true,
  personalizePrompt: normalizePersonalizePrompt(
    storedGeneral.personalizePrompt,
  ),
};

export function getGeneralSettings(): GeneralSettings {
  return cached;
}

type LanguageChangeHandler = (lang: UiLang) => void;
let onLanguageChanged: LanguageChangeHandler | null = null;

export function setOnLanguageChanged(handler: LanguageChangeHandler): void {
  onLanguageChanged = handler;
}

export function registerSettings(ipcMain: IpcMain): void {
  handleIpc("settings:get-general", () => cached);
  handleIpc("settings:set-general", (_e, partial: Partial<GeneralSettings>) => {
    const personalizePrompt =
      partial.personalizePrompt === undefined
        ? cached.personalizePrompt
        : normalizePersonalizePrompt(partial.personalizePrompt);
    cached = { ...cached, ...partial, autosave: true, personalizePrompt };
    store.set("general", cached);
    BrowserWindow.getAllWindows().forEach((win) => {
      win.webContents.send("settings:changed", cached);
    });
    if (partial.language) {
      onLanguageChanged?.(partial.language);
    }
    void scanPlugins();
    return cached;
  });
}
