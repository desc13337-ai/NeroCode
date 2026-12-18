import {
  app,
  shell,
  BrowserWindow,
  ipcMain,
  dialog,
  clipboard,
  Menu,
  TouchBar,
  screen,
} from "electron";
import { basename } from "node:path";
import { join } from "node:path";
import { statSync } from "node:fs";
import { registerAgent } from "./agent";
import { registerFileSystem } from "./fileSystem";
import { registerTerminal, killAllTerminals } from "./terminal";
import {
  registerSettings,
  getGeneralSettings,
  setOnLanguageChanged,
} from "./settings";
import { registerProviders } from "./providers";
import { registerMcp } from "./mcp";
import { registerTranscribe } from "./transcribe";
import { registerSkills } from "./skills";
import { registerCrabPluginsIpc } from "./crabPluginsIpc";
import { registerPluginsIpc } from "./plugins";
import { registerGithub, registerSsh } from "./github";
import { registerRemote } from "./remote";
import { registerLsp, killAllLsp } from "./lsp";
import { registerBrowserBridge } from "./browser";
import { registerChatsIpc } from "./chats";
import { registerAttachmentParser } from "./attachmentParser";

import Store from "electron-store";

const viewStore = new Store<{ lastViewMode: "agent" | "ide" }>({
  name: "crab-view-mode",
  defaults: { lastViewMode: "agent" },
});

interface StoredMainWindowState {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}

const windowStore = new Store<{
  mainWindow: StoredMainWindowState | null;
}>({
  name: "crab-window-state",
  defaults: { mainWindow: null },
});

function loadMainWindowState(): StoredMainWindowState | null {
  const value = windowStore.get("mainWindow");
  if (!value) return null;
  if (
    !Number.isFinite(value.x) ||
    !Number.isFinite(value.y) ||
    !Number.isFinite(value.width) ||
    !Number.isFinite(value.height) ||
    value.width < 720 ||
    value.height < 480
  ) {
    return null;
  }
  const visibleMargin = 80;
  const visible = screen.getAllDisplays().some(({ workArea }) => {
    return (
      value.x + value.width > workArea.x + visibleMargin &&
      value.x < workArea.x + workArea.width - visibleMargin &&
      value.y + value.height > workArea.y + visibleMargin &&
      value.y < workArea.y + workArea.height - visibleMargin
    );
  });
  return visible ? value : null;
}

function saveMainWindowState(target: BrowserWindow): void {
  if (target.isDestroyed()) return;
  const bounds = target.getNormalBounds();
  windowStore.set("mainWindow", {
    ...bounds,
    maximized: target.isMaximized(),
  });
}

const isDev = !app.isPackaged;



app.commandLine.appendSwitch("disable-lcd-text");
app.commandLine.appendSwitch("disable-font-subpixel-positioning");

app.setName(isDev ? "NeroCode Dev" : "NeroCode");
if (process.platform === "win32")
  app.setAppUserModelId(isDev ? "com.nerocode.dev" : "com.nerocode.app");

const appIcon = join(
  __dirname,
  process.platform === "win32"
    ? "../../resources/icon.ico"
    : "../../resources/icon.png",
);

const isMac = process.platform === "darwin";

function fixMacPath(): void {
  if (!isMac) return;
  const home = process.env.HOME || `/Users/${process.env.USER || ""}`;
  const extraPaths = [
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    "/usr/local/sbin",
    `${home}/.nvm/versions/node/current/bin`,
    `${home}/.cargo/bin`,
    `${home}/.bun/bin`,
    `${home}/.local/bin`,
    "/Library/Apple/usr/bin",
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
  ];
  const existing = (process.env.PATH || "").split(":");
  const merged = Array.from(new Set([...extraPaths, ...existing])).filter(
    Boolean,
  );
  process.env.PATH = merged.join(":");
}
fixMacPath();

let currentLang = "ru";

type MenuTranslations = {
  aboutApp: string;
  settings: string;
  hideApp: string;
  hideOthers: string;
  showAll: string;
  quitApp: string;
  file: string;
  newSession: string;
  openFolder: string;
  save: string;
  saveAll: string;
  closeWindow: string;
  edit: string;
  undo: string;
  redo: string;
  cut: string;
  copy: string;
  paste: string;
  selectAll: string;
  searchWorkspace: string;
  view: string;
  quickPalette: string;
  toggleSidebar: string;
  toggleChat: string;
  toggleTerminal: string;
  toggleBrowser: string;
  zoomIn: string;
  zoomOut: string;
  zoomReset: string;
  fullScreen: string;
  devTools: string;
  window: string;
  minimize: string;
  zoom: string;
  front: string;
  help: string;
};


const menuDicts: Record<string, MenuTranslations> = {
  ru: {
    aboutApp: "О программе NeroCode",
    settings: "Настройки...",
    hideApp: "Скрыть NeroCode",
    hideOthers: "Скрыть остальные",
    showAll: "Показать все",
    quitApp: "Завершить NeroCode",
    file: "Файл",
    newSession: "Новая сессия агента",
    openFolder: "Открыть папку...",
    save: "Сохранить",
    saveAll: "Сохранить всё",
    closeWindow: "Закрыть окно",
    edit: "Правка",
    undo: "Отменить",
    redo: "Повторить",
    cut: "Вырезать",
    copy: "Копировать",
    paste: "Вставить",
    selectAll: "Выделить всё",
    searchWorkspace: "Поиск в проекте",
    view: "Ви��",
    quickPalette: "Панель команд / Поиск",
    toggleSidebar: "Боковая панель файлов",
    toggleChat: "Панель чата агента",
    toggleTerminal: "Встроенный терминал",
    toggleBrowser: "Браузер агента",
    zoomIn: "Увеличить",
    zoomOut: "Уменьшить",
    zoomReset: "Сбросить масштаб",
    fullScreen: "Полноэкранный режим",
    devTools: "Инструменты разработчика",
    window: "Окно",
    minimize: "Свернуть",
    zoom: "Изменить размер",
    front: "Все окна на передний план",
    help: "Справка",
  },
  zh: {
    aboutApp: "关于 NeroCode",
    settings: "设置...",
    hideApp: "隐藏 NeroCode",
    hideOthers: "隐藏其他",
    showAll: "显示全部",
    quitApp: "退出 NeroCode",
    file: "文件",
    newSession: "新建 Agent 会话",
    openFolder: "打开文件夹...",
    save: "保存",
    saveAll: "全部保存",
    closeWindow: "关闭窗口",
    edit: "编辑",
    undo: "撤销",
    redo: "重做",
    cut: "剪切",
    copy: "复制",
    paste: "粘贴",
    selectAll: "全选",
    searchWorkspace: "在项目全局搜索",
    view: "视图",
    quickPalette: "命令面板 / 快速打开",
    toggleSidebar: "切换文件侧边栏",
    toggleChat: "切换 Agent 聊天面板",
    toggleTerminal: "切换内置终端",
    toggleBrowser: "切换 Agent 浏览器",
    zoomIn: "放大",
    zoomOut: "缩小",
    zoomReset: "重置缩放",
    fullScreen: "切换全屏",
    devTools: "开���者工具",
    window: "窗口",
    minimize: "最小化",
    zoom: "缩放窗口",
    front: "前置所有窗口",
    help: "帮助",
  },
  es: {
    aboutApp: "Acerca de NeroCode",
    settings: "Configuración...",
    hideApp: "Ocultar NeroCode",
    hideOthers: "Ocultar otros",
    showAll: "Mostrar todo",
    quitApp: "Salir de NeroCode",
    file: "Archivo",
    newSession: "Nueva sesión de agente",
    openFolder: "Abrir carpeta...",
    save: "Guardar",
    saveAll: "Guardar todo",
    closeWindow: "Cerrar ventana",
    edit: "Edición",
    undo: "Deshacer",
    redo: "Rehacer",
    cut: "Cortar",
    copy: "Copiar",
    paste: "Pegar",
    selectAll: "Seleccionar todo",
    searchWorkspace: "Buscar en el proyecto",
    view: "Ver",
    quickPalette: "Paleta de comandos",
    toggleSidebar: "Alternar barra lateral",
    toggleChat: "Alternar chat de agente",
    toggleTerminal: "Alternar terminal",
    toggleBrowser: "Alternar navegador",
    zoomIn: "Acercar",
    zoomOut: "Alejar",
    zoomReset: "Restablecer zoom",
    fullScreen: "Pantalla completa",
    devTools: "Herramientas de desarrollo",
    window: "Ventana",
    minimize: "Minimizar",
    zoom: "Zoom",
    front: "Traer todo al frente",
    help: "Ayuda",
  },
  fr: {
    aboutApp: "À propos de NeroCode",
    settings: "Paramètres...",
    hideApp: "Masquer NeroCode",
    hideOthers: "Masquer les autres",
    showAll: "Tout afficher",
    quitApp: "Quitter NeroCode",
    file: "Fichier",
    newSession: "Nouvelle session d'agent",
    openFolder: "Ouvrir un dossier...",
    save: "Enregistrer",
    saveAll: "Tout enregistrer",
    closeWindow: "Fermer la fenêtre",
    edit: "Édition",
    undo: "Annuler",
    redo: "Rétablir",
    cut: "Couper",
    copy: "Copier",
    paste: "Coller",
    selectAll: "Tout sélectionner",
    searchWorkspace: "Rechercher dans le projet",
    view: "Affichage",
    quickPalette: "Palette de commandes",
    toggleSidebar: "Afficher/Masquer la barre latérale",
    toggleChat: "Afficher/Masquer le chat",
    toggleTerminal: "Afficher/Masquer le terminal",
    toggleBrowser: "Afficher/Masquer le navigateur",
    zoomIn: "Zoom avant",
    zoomOut: "Zoom arrière",
    zoomReset: "Réinitialiser le zoom",
    fullScreen: "Plein écran",
    devTools: "Outils de développement",
    window: "Fenêtre",
    minimize: "Réduire",
    zoom: "Zoom",
    front: "Tout ramener au premier plan",
    help: "Aide",
  },
  pt: {
    aboutApp: "Sobre o NeroCode",
    settings: "Configurações...",
    hideApp: "Ocultar NeroCode",
    hideOthers: "Ocultar outros",
    showAll: "Mostrar tudo",
    quitApp: "Encerrar NeroCode",
    file: "Arquivo",
    newSession: "Nova sessão do agente",
    openFolder: "Abrir pasta...",
    save: "Salvar",
    saveAll: "Salvar tudo",
    closeWindow: "Fechar janela",
    edit: "Editar",
    undo: "Desfazer",
    redo: "Refazer",
    cut: "Recortar",
    copy: "Copiar",
    paste: "Colar",
    selectAll: "Selecionar tudo",
    searchWorkspace: "Buscar no projeto",
    view: "Visualizar",
    quickPalette: "Paleta de comandos",
    toggleSidebar: "Alternar barra lateral",
    toggleChat: "Alternar chat do agente",
    toggleTerminal: "Alternar terminal",
    toggleBrowser: "Alternar navegador",
    zoomIn: "Mais zoom",
    zoomOut: "Menos zoom",
    zoomReset: "Redefinir zoom",
    fullScreen: "Tela cheia",
    devTools: "Ferramentas do desenvolvedor",
    window: "Janela",
    minimize: "Minimizar",
    zoom: "Zoom",
    front: "Trazer tudo para a frente",
    help: "Ajuda",
  },
  id: {
    aboutApp: "Tentang NeroCode",
    settings: "Pengaturan...",
    hideApp: "Sembunyikan NeroCode",
    hideOthers: "Sembunyikan Lainnya",
    showAll: "Tampilkan Semua",
    quitApp: "Keluar NeroCode",
    file: "Berkas",
    newSession: "Sesi Agen Baru",
    openFolder: "Buka Folder...",
    save: "Simpan",
    saveAll: "Simpan Semua",
    closeWindow: "Tutup Jendela",
    edit: "Edit",
    undo: "Batalkan",
    redo: "Ulangi",
    cut: "Potong",
    copy: "Salin",
    paste: "Tempel",
    selectAll: "Pilih Semua",
    searchWorkspace: "Cari di Proyek",
    view: "Tampilan",
    quickPalette: "Palet Perintah",
    toggleSidebar: "Beralih Bilah Sisi",
    toggleChat: "Beralih Obrolan Agen",
    toggleTerminal: "Beralih Terminal",
    toggleBrowser: "Beralih Peramban",
    zoomIn: "Perbesar",
    zoomOut: "Perkecil",
    zoomReset: "Atur Ulang Zoom",
    fullScreen: "Layar Penuh",
    devTools: "Alat Pengembang",
    window: "Jendela",
    minimize: "Minimalkan",
    zoom: "Zoom",
    front: "Bawa Semua ke Depan",
    help: "Bantuan",
  },
  hi: {
    aboutApp: "NeroCode के बारे में",
    settings: "सेटिंग्स...",
    hideApp: "NeroCode छिपाएं",
    hideOthers: "अन्य छिपाएं",
    showAll: "सभी दिखाएं",
    quitApp: "NeroCode से बाहर निकलें",
    file: "फाइल",
    newSession: "नया एजेंट सत्र",
    openFolder: "फ़ोल्डर खोलें...",
    save: "सहेजें",
    saveAll: "सभी सहेजें",
    closeWindow: "विंडो बंद करें",
    edit: "संपादन",
    undo: "पूर्ववत करें",
    redo: "फिर से करें",
    cut: "कट करें",
    copy: "कॉपी करें",
    paste: "पेस्ट करें",
    selectAll: "सभी चुनें",
    searchWorkspace: "प्रोजेक्ट में खोजें",
    view: "देखें",
    quickPalette: "कमांड पैलेट",
    toggleSidebar: "साइडबार टॉगल करें",
    toggleChat: "चैट टॉगल करें",
    toggleTerminal: "टर्मिनल टॉगल करें",
    toggleBrowser: "ब्राउज़र टॉगल करें",
    zoomIn: "ज़ूम इन",
    zoomOut: "ज़ूम आउट",
    zoomReset: "ज़ूम रीसेट करें",
    fullScreen: "फुल स्क्रीन",
    devTools: "डेवलपर टूल्स",
    window: "विंडो",
    minimize: "मिनिमाइज करें",
    zoom: "ज़ूम",
    front: "सब कुछ सामने लाएं",
    help: "सहायता",
  },
  bn: {
    aboutApp: "NeroCode সম্পর্কে",
    settings: "সেটিংস...",
    hideApp: "NeroCode লুকান",
    hideOthers: "অন্যান্য লুকান",
    showAll: "সব দেখান",
    quitApp: "NeroCode বন্ধ করুন",
    file: "ফাইল",
    newSession: "নতুন এজেন্ট সেশন",
    openFolder: "ফোল্ডার খুলুন...",
    save: "সংরক্ষণ করুন",
    saveAll: "সব সংরক্ষণ করুন",
    closeWindow: "উইন্ডো বন্ধ করুন",
    edit: "সম্পাদনা",
    undo: "পূর্বাবস্থায় ফেরান",
    redo: "পুনরায় করুন",
    cut: "কাট",
    copy: "কপি",
    paste: "পেস্ট",
    selectAll: "সব নির্বাচন করুন",
    searchWorkspace: "প্রজেক্টে খুঁজুন",
    view: "ভিউ",
    quickPalette: "কমান্ড প্যালেট",
    toggleSidebar: "সাইডবার টগল করুন",
    toggleChat: "চ্যাট টগল করুন",
    toggleTerminal: "টার্মিনাল টগল করুন",
    toggleBrowser: "ব্রাউজার টগল করুন",
    zoomIn: "জুম ইন",
    zoomOut: "জুম আউট",
    zoomReset: "জুম রিসেট",
    fullScreen: "ফুল স্ক্রিন",
    devTools: "ডেভেলপার টুলস",
    window: "উইন্ডো",
    minimize: "মিনিমাই��",
    zoom: "জুম",
    front: "সব সামনে আনুন",
    help: "সাহায্য",
  },
  ar: {
    aboutApp: "حول NeroCode",
    settings: "الإعدادات...",
    hideApp: "إخفاء NeroCode",
    hideOthers: "إخفاء الآخرين",
    showAll: "إظهار الكل",
    quitApp: "إنهاء NeroCode",
    file: "ملف",
    newSession: "جلسة وكيل جديدة",
    openFolder: "فتح مجلد...",
    save: "حفظ",
    saveAll: "حفظ الكل",
    closeWindow: "إغلاق النافذة",
    edit: "تعديل",
    undo: "تراجع",
    redo: "إعادة",
    cut: "قص",
    copy: "نسخ",
    paste: "لصق",
    selectAll: "تحديد الكل",
    searchWorkspace: "البحث في المشروع",
    view: "عرض",
    quickPalette: "لوحة الأوامر",
    toggleSidebar: "تبديل شريط الملفات",
    toggleChat: "تبديل المحادثة",
    toggleTerminal: "تبديل الطرفية",
    toggleBrowser: "تبديل المتصفح",
    zoomIn: "تكبير",
    zoomOut: "تصغير",
    zoomReset: "إعادة ضبط التكبير",
    fullScreen: "ملء الشاشة",
    devTools: "أدوات التطوير",
    window: "نافذة",
    minimize: "تصغير",
    zoom: "تك��ير",
    front: "جلب الكل للمقدمة",
    help: "مساعدة",
  },
  en: {
    aboutApp: "About NeroCode",
    settings: "Settings...",
    hideApp: "Hide NeroCode",
    hideOthers: "Hide Others",
    showAll: "Show All",
    quitApp: "Quit NeroCode",
    file: "File",
    newSession: "New Agent Session",
    openFolder: "Open Folder...",
    save: "Save",
    saveAll: "Save All",
    closeWindow: "Close Window",
    edit: "Edit",
    undo: "Undo",
    redo: "Redo",
    cut: "Cut",
    copy: "Copy",
    paste: "Paste",
    selectAll: "Select All",
    searchWorkspace: "Search in Project",
    view: "View",
    quickPalette: "Command Palette / Quick Open",
    toggleSidebar: "Toggle Files Sidebar",
    toggleChat: "Toggle Agent Chat",
    toggleTerminal: "Toggle Terminal",
    toggleBrowser: "Toggle Agent Browser",
    zoomIn: "Zoom In",
    zoomOut: "Zoom Out",
    zoomReset: "Reset Zoom",
    fullScreen: "Toggle Full Screen",
    devTools: "Toggle Developer Tools",
    window: "Window",
    minimize: "Minimize",
    zoom: "Zoom",
    front: "Bring All to Front",
    help: "Help",
  },
};

function getMenuTranslations(lang: string): MenuTranslations {
  return menuDicts[lang] ?? menuDicts.en;
}

function sendMenuAction(action: string): void {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;
  if (win && !win.isDestroyed()) {
    win.webContents.send("menu:action", action);
  }
}

function setupAppMenu(lang: string = currentLang): void {
  currentLang = lang;
  const t = getMenuTranslations(lang);
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              {
                label: t.aboutApp,
                click: () => sendMenuAction("about"),
              },
              { type: "separator" as const },
              {
                label: t.settings,
                accelerator: "CmdOrCtrl+,",
                click: () => sendMenuAction("settings"),
              },
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const, label: t.hideApp },
              { role: "hideOthers" as const, label: t.hideOthers },
              { role: "unhide" as const, label: t.showAll },
              { type: "separator" as const },
              { role: "quit" as const, label: t.quitApp },
            ],
          },
        ]
      : []),
    {
      label: t.file,
      submenu: [
        {
          label: t.newSession,
          accelerator: "CmdOrCtrl+N",
          click: () => sendMenuAction("new-session"),
        },
        {
          label: t.openFolder,
          accelerator: "CmdOrCtrl+O",
          click: () => sendMenuAction("open-folder"),
        },
        ...(isMac
          ? [
              {
                label: "Recent Documents",
                role: "recentDocuments" as const,
                submenu: [
                  {
                    label: "Clear Recent",
                    role: "clearRecentDocuments" as const,
                  },
                ],
              },
            ]
          : []),
        { type: "separator" },
        {
          label: t.save,
          accelerator: "CmdOrCtrl+S",
          click: () => sendMenuAction("save"),
        },
        {
          label: t.saveAll,
          accelerator: "CmdOrCtrl+Shift+S",
          click: () => sendMenuAction("save-all"),
        },
        { type: "separator" },
        {
          label: t.closeWindow,
          accelerator: "CmdOrCtrl+W",
          role: "close",
        },
      ],
    },
    {
      label: t.edit,
      submenu: [
        { role: "undo", label: t.undo },
        { role: "redo", label: t.redo },
        { type: "separator" },
        { role: "cut", label: t.cut },
        { role: "copy", label: t.copy },
        { role: "paste", label: t.paste },
        { role: "selectAll", label: t.selectAll },
        { type: "separator" },
        {
          label: t.searchWorkspace,
          accelerator: "CmdOrCtrl+Shift+F",
          click: () => sendMenuAction("search-workspace"),
        },
      ],
    },
    {
      label: t.view,
      submenu: [
        {
          label: t.quickPalette,
          accelerator: "CmdOrCtrl+P",
          click: () => sendMenuAction("quick-palette"),
        },
        { type: "separator" },
        {
          label: t.toggleSidebar,
          accelerator: "CmdOrCtrl+B",
          click: () => sendMenuAction("toggle-sidebar"),
        },
        {
          label: t.toggleChat,
          accelerator: "CmdOrCtrl+J",
          click: () => sendMenuAction("toggle-chat"),
        },
        {
          label: t.toggleTerminal,
          accelerator: "CmdOrCtrl+`",
          click: () => sendMenuAction("toggle-terminal"),
        },
        {
          label: t.toggleBrowser,
          accelerator: "CmdOrCtrl+Shift+B",
          click: () => sendMenuAction("toggle-browser"),
        },
        { type: "separator" },
        {
          label: t.zoomIn,
          accelerator: "CmdOrCtrl+=",
          click: () => sendMenuAction("zoom-in"),
        },
        {
          label: t.zoomOut,
          accelerator: "CmdOrCtrl+-",
          click: () => sendMenuAction("zoom-out"),
        },
        {
          label: t.zoomReset,
          accelerator: "CmdOrCtrl+0",
          click: () => sendMenuAction("zoom-reset"),
        },
        { role: "togglefullscreen", label: t.fullScreen },
        {
          label: t.devTools || "Toggle Developer Tools",
          accelerator: "CmdOrCtrl+Alt+I",
          click: (_item, focusedWindow) => {
            if (
              focusedWindow &&
              "webContents" in focusedWindow &&
              !focusedWindow.isDestroyed()
            ) {
              (focusedWindow as BrowserWindow).webContents.toggleDevTools();
            }
          },
        },
      ],
    },
    {
      label: t.window,
      submenu: [
        { role: "minimize", label: t.minimize },
        { role: "zoom", label: t.zoom },
        ...(isMac
          ? [
              { type: "separator" as const },
              { role: "front" as const, label: t.front },
            ]
          : []),
      ],
    },
    {
      label: t.help,
      submenu: [
        {
          label: t.aboutApp,
          click: () => sendMenuAction("about"),
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
  setupDockMenu(lang);
}

function setupDockMenu(lang: string = currentLang): void {
  if (!isMac || !app.dock) return;
  const t = getMenuTranslations(lang);
  const dockMenu = Menu.buildFromTemplate([
    {
      label: t.newSession,
      click: () => sendMenuAction("new-session"),
    },
    {
      label: t.openFolder,
      click: () => sendMenuAction("open-folder"),
    },
    { type: "separator" as const },
    {
      label: t.toggleTerminal,
      click: () => sendMenuAction("toggle-terminal"),
    },
  ]);
  app.dock.setMenu(dockMenu);
}

function createMacTouchBar(): Electron.TouchBar | null {
  if (!isMac || !TouchBar) return null;
  const { TouchBarButton, TouchBarSpacer } = TouchBar;
  const newSessionBtn = new TouchBarButton({
    label: "✨ New Agent",
    backgroundColor: "#222222",
    click: () => sendMenuAction("new-session"),
  });
  const openFolderBtn = new TouchBarButton({
    label: "📁 Open Folder",
    backgroundColor: "#222222",
    click: () => sendMenuAction("open-folder"),
  });
  const terminalBtn = new TouchBarButton({
    label: "💻 Terminal",
    backgroundColor: "#222222",
    click: () => sendMenuAction("toggle-terminal"),
  });
  const searchBtn = new TouchBarButton({
    label: "🔍 Command Palette",
    backgroundColor: "#222222",
    click: () => sendMenuAction("quick-palette"),
  });
  return new TouchBar({
    items: [
      newSessionBtn,
      new TouchBarSpacer({ size: "small" }),
      openFolderBtn,
      new TouchBarSpacer({ size: "small" }),
      terminalBtn,
      new TouchBarSpacer({ size: "flexible" }),
      searchBtn,
    ],
  });
}

function handleIpc(
  channel: string,
  
  handler: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => any,
): void {
  ipcMain.removeHandler(channel);
  ipcMain.handle(channel, handler);
}

handleIpc("app:set-language", (_e, lang: string) => {
  if (typeof lang === "string") setupAppMenu(lang);
  return true;
});

handleIpc(
  "app:set-represented-file",
  (_e, payload: { path: string | null; isDirty?: boolean }) => {
    if (!isMac || !mainWindow || mainWindow.isDestroyed()) return false;
    if (payload.path) {
      try {
        mainWindow.setRepresentedFilename(payload.path);
      } catch {}
    } else {
      try {
        mainWindow.setRepresentedFilename("");
      } catch {}
    }
    if (typeof payload.isDirty === "boolean") {
      try {
        mainWindow.setDocumentEdited(payload.isDirty);
      } catch {}
    }
    return true;
  },
);

app.on("web-contents-created", (_event, contents) => {
  contents.on("before-input-event", (event, input) => {
    const key = input.key.toLowerCase();
    const blocked =
      key === "f12" ||
      (input.control && input.shift && ["i", "j", "c"].includes(key)) ||
      (input.meta && input.alt && ["i", "j", "c"].includes(key));
    if (blocked) event.preventDefault();
  });
  contents.on("devtools-opened", () => contents.closeDevTools());
  contents.on("context-menu", (_e, params) => {
    const tr = getMenuTranslations(currentLang);
    const hasSelection = params.selectionText.trim().length > 0;
    const canCopy = params.editFlags.canCopy || hasSelection;

    if (!params.isEditable && !hasSelection) return;

    const menu = Menu.buildFromTemplate([
      {
        role: "undo" as const,
        label: tr.undo,
        enabled: params.editFlags.canUndo,
      },
      {
        role: "redo" as const,
        label: tr.redo,
        enabled: params.editFlags.canRedo,
      },
      { type: "separator" as const },
      { role: "cut" as const, label: tr.cut, enabled: params.editFlags.canCut },
      { role: "copy" as const, label: tr.copy, enabled: canCopy },
      {
        role: "paste" as const,
        label: tr.paste,
        enabled: params.editFlags.canPaste,
      },
      { type: "separator" as const },
      {
        role: "selectAll" as const,
        label: tr.selectAll,
        enabled: params.editFlags.canSelectAll,
      },
    ]);
    menu.popup();
  });
});

const frameOptions: Electron.BrowserWindowConstructorOptions = isMac
  ? {
      titleBarStyle: "hiddenInset",
      trafficLightPosition: { x: 12, y: 10 },
      vibrancy: "under-window",
      visualEffectState: "followWindow",
    }
  : { frame: false, titleBarStyle: "hidden" };

let editorWindow: BrowserWindow | null = null;

let mainWindow: BrowserWindow | null = null;

let mainWindowHiddenByUser = false;

let agentWindow: BrowserWindow | null = null;

let pendingMacOpen: string | null = null;

let isQuitting = false;

function pathFromArgv(argv: string[]): string | null {
  const args = argv.slice(app.isPackaged ? 1 : 2);
  for (const a of args) {
    if (!a || a.startsWith("-")) continue;
    try {
      statSync(a);
      return a;
    } catch {}
  }
  return null;
}

function deliverOpenPath(target: string): void {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  let isDir = false;
  try {
    isDir = statSync(target).isDirectory();
  } catch {
    return;
  }
  const send = (): void => {
    win.webContents.send("app:open-path", { path: target, isDir });
    if (isMac && target) {
      try {
        app.addRecentDocument(target);
      } catch {}
    }
  };
  if (win.webContents.isLoading()) {
    win.webContents.once("did-finish-load", send);
  } else {
    send();
  }
  if (win.isMinimized()) win.restore();
  win.focus();
}

function editorUrl(): { url?: string; file?: string } {
  if (isDev && process.env["ELECTRON_RENDERER_URL"]) {
    return { url: `${process.env["ELECTRON_RENDERER_URL"]}#editor` };
  }
  return { file: join(__dirname, "../renderer/index.html") };
}

function openEditorWindow(path: string): void {
  if (editorWindow && !editorWindow.isDestroyed()) {
    if (editorWindow.isMinimized()) editorWindow.restore();
    editorWindow.focus();
    editorWindow.webContents.send("editor:open-file", path);
    return;
  }

  editorWindow = new BrowserWindow({
    width: 980,
    height: 680,
    minWidth: 480,
    minHeight: 320,
    show: false,
    ...frameOptions,
    backgroundColor: "#181818",
    icon: appIcon,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: true,
    },
  });

  const ed = editorWindow;
  ed.on("ready-to-show", () => ed.show());
  ed.webContents.on("did-finish-load", () =>
    ed.webContents.send("editor:open-file", path),
  );
  ed.on("closed", () => {
    editorWindow = null;
  });
  ed.on("maximize", () => ed.webContents.send("window:maximized", true));
  ed.on("unmaximize", () => ed.webContents.send("window:maximized", false));
  ed.webContents.setWindowOpenHandler((details) => {
    if (
      details.url.startsWith("http://") ||
      details.url.startsWith("https://")
    ) {
      shell.openExternal(details.url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });

  const target = editorUrl();
  if (target.url) ed.loadURL(target.url);
  else ed.loadFile(target.file!, { hash: "editor" });
}

interface DiffPayload {
  path: string;
  original: string;
  modified: string;
}

function openEditorWindowDiff(payload: DiffPayload): void {
  if (editorWindow && !editorWindow.isDestroyed()) {
    if (editorWindow.isMinimized()) editorWindow.restore();
    editorWindow.focus();
    editorWindow.webContents.send("editor:open-diff", payload);
    return;
  }
  openEditorWindow(payload.path);
  const ed = editorWindow;
  if (ed) {
    ed.webContents.once("did-finish-load", () =>
      ed.webContents.send("editor:open-diff", payload),
    );
  }
}

function createWindow(): BrowserWindow {
  const savedMainWindowState = loadMainWindowState();
  let mainWindowHiddenForInitialAgent = false;
  const win = new BrowserWindow({
    ...(savedMainWindowState
      ? {
          x: savedMainWindowState.x,
          y: savedMainWindowState.y,
          width: savedMainWindowState.width,
          height: savedMainWindowState.height,
        }
      : { width: 1254, height: 767 }),
    minWidth: 720,
    minHeight: 480,
    resizable: true,
    movable: true,
    show: false,
    ...frameOptions,
    backgroundColor: "#181818",
    icon: appIcon,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      devTools: true,
    },
  });

  let windowStateTimer: NodeJS.Timeout | null = null;
  const scheduleWindowStateSave = (): void => {
    if (windowStateTimer) clearTimeout(windowStateTimer);
    windowStateTimer = setTimeout(() => {
      windowStateTimer = null;
      saveMainWindowState(win);
    }, 180);
  };
  win.on("resize", scheduleWindowStateSave);
  win.on("move", scheduleWindowStateSave);
  win.on("close", (event) => {
    if (windowStateTimer) clearTimeout(windowStateTimer);
    windowStateTimer = null;
    saveMainWindowState(win);

    if (!isQuitting && agentWindow && !agentWindow.isDestroyed()) {
      event.preventDefault();
      mainWindowHiddenByUser = true;
      win.hide();
    }
  });

  win.webContents.on(
    "console-message",
    (_event, level, message, line, sourceId) => {
      const srcName = sourceId
        ? sourceId.split("/").pop()?.split("?")[0]
        : "renderer";
      const levelNames = ["LOG", "WARN", "ERROR"];
      const tag = levelNames[level] ?? "LOG";
      console.log(`[Renderer:${tag}] (${srcName}:${line}) ${message}`);
    },
  );

  win.on("ready-to-show", () => {
    if (savedMainWindowState?.maximized) win.maximize();
    const lastMode = viewStore.get("lastViewMode");
    if (lastMode !== "ide") {
      mainWindowHiddenForInitialAgent = true;
      win.hide();
      openAgentWindow();
    } else {
      mainWindowHiddenForInitialAgent = false;
      win.show();
      win.focus();
    }
  });

  win.on("maximize", () => {
    win.webContents.send("window:maximized", true);
    saveMainWindowState(win);
  });
  win.on("unmaximize", () => {
    win.webContents.send("window:maximized", false);
    saveMainWindowState(win);
  });
  win.on("enter-full-screen", () =>
    win.webContents.send("window:fullscreen", true),
  );
  win.on("leave-full-screen", () =>
    win.webContents.send("window:fullscreen", false),
  );

  win.on("focus", () => {
    if (isMac && app.dock) {
      try {
        app.dock.setBadge("");
      } catch {}
    }
  });

  if (isMac) {
    try {
      const touchBar = createMacTouchBar();
      if (touchBar) win.setTouchBar(touchBar);
    } catch {}
  }

  mainWindow = win;
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
    mainWindowHiddenForInitialAgent = false;
    mainWindowHiddenByUser = false;
  });

  function openAgentWindow(): boolean {
    viewStore.set("lastViewMode", "agent");

    if (agentWindow && !agentWindow.isDestroyed()) {
      if (agentWindow.isMinimized()) agentWindow.restore();
      agentWindow.show();
      agentWindow.focus();
      return true;
    }

    agentWindow = new BrowserWindow({
      width: 1100,
      height: 760,
      minWidth: 720,
      minHeight: 520,
      show: false,
      ...frameOptions,
      backgroundColor: "#181818",
      icon: appIcon,
      webPreferences: {
        preload: join(__dirname, "../preload/index.js"),
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: true,
        devTools: true,
      },
    });

    agentWindow.on("ready-to-show", () => {
      const next = agentWindow;
      if (!next || next.isDestroyed()) return;
      next.show();
      next.focus();
    });
    agentWindow.on("closed", () => {
      agentWindow = null;
      if (isQuitting) return;
      if (mainWindowHiddenForInitialAgent) {
        mainWindowHiddenForInitialAgent = false;
        const hiddenInitialIde = mainWindow;
        if (hiddenInitialIde && !hiddenInitialIde.isDestroyed()) {
          hiddenInitialIde.close();
        }
        return;
      }
      if (mainWindowHiddenByUser) {
        mainWindowHiddenByUser = false;
        const hiddenUserIde = mainWindow;
        if (hiddenUserIde && !hiddenUserIde.isDestroyed()) {
          hiddenUserIde.close();
        }
        return;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        viewStore.set("lastViewMode", "ide");
      }
    });
    agentWindow.on("maximize", () =>
      agentWindow?.webContents.send("window:maximized", true),
    );
    agentWindow.on("unmaximize", () =>
      agentWindow?.webContents.send("window:maximized", false),
    );
    agentWindow.webContents.on("did-fail-load", () => {
      const failed = agentWindow;
      agentWindow = null;
      if (failed && !failed.isDestroyed()) failed.destroy();
    });

    if (isDev && process.env["ELECTRON_RENDERER_URL"]) {
      agentWindow.loadURL(`${process.env["ELECTRON_RENDERER_URL"]}#agent`);
    } else {
      const filePath = join(__dirname, "../renderer/index.html");
      console.log(`[Main] Loading agent window file: ${filePath}#agent`);
      agentWindow.loadFile(filePath, {
        hash: "agent",
      });
    }

    return true;
  }

  win.webContents.session.setPermissionRequestHandler(
    (_wc, permission, callback) => {
      if (permission === "media") {
        callback(true);
        return;
      }
      callback(false);
    },
  );

  win.webContents.setWindowOpenHandler((details) => {
    if (
      details.url.startsWith("http://") ||
      details.url.startsWith("https://")
    ) {
      shell.openExternal(details.url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });

  handleIpc("window:minimize", (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize();
  });
  handleIpc("window:toggle-maximize", (event) => {
    const targetWindow = BrowserWindow.fromWebContents(event.sender);
    if (!targetWindow) return false;
    if (targetWindow.isMaximized()) targetWindow.unmaximize();
    else targetWindow.maximize();
    return targetWindow.isMaximized();
  });
  handleIpc("window:close", (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close();
  });
  handleIpc("window:is-maximized", (event) => {
    return BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false;
  });
  handleIpc("app:toggle-devtools", (event) => {
    const targetWindow = BrowserWindow.fromWebContents(event.sender);
    if (!targetWindow || targetWindow.isDestroyed()) return false;
    targetWindow.webContents.toggleDevTools();
    return true;
  });
  const ZOOM_MIN = -3;
  const ZOOM_MAX = 6;
  handleIpc("window:zoom", (event, delta: number) => {
    const wc = event.sender;
    if (delta === 0) {
      wc.setZoomLevel(0);
    } else {
      const next = Math.min(
        ZOOM_MAX,
        Math.max(ZOOM_MIN, wc.getZoomLevel() + delta),
      );
      wc.setZoomLevel(next);
    }
    return wc.getZoomLevel();
  });

  handleIpc("project:open-dialog", async (event, title?: string) => {
    const targetWindow = BrowserWindow.fromWebContents(event.sender) ?? win;
    const result = await dialog.showOpenDialog(targetWindow, {
      title:
        typeof title === "string" && title.trim()
          ? title.trim()
          : "Открыть проект",
      properties: ["openDirectory"],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const path = result.filePaths[0];
    return { path, name: basename(path) };
  });

  handleIpc("app:open-agent-window", () => {
    return openAgentWindow();
  });

  handleIpc("app:return-to-ide", (_event, sessionSnapshot?: unknown) => {
    viewStore.set("lastViewMode", "ide");
    mainWindowHiddenForInitialAgent = false;
    mainWindowHiddenByUser = false;
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (sessionSnapshot) {
      mainWindow.webContents.send("app:agent-sessions", sessionSnapshot);
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return true;
  });

  handleIpc("project:reveal", async (_e, path: string) => {
    if (!path) return false;
    await shell.openPath(path);
    return true;
  });

  handleIpc("editor:open", (_e, path: string) => {
    if (!path) return false;
    openEditorWindow(path);
    return true;
  });

  handleIpc(
    "editor:open-diff",
    (_e, payload: { path: string; original: string; modified: string }) => {
      if (!payload?.path) return false;
      openEditorWindowDiff(payload);
      return true;
    },
  );

  handleIpc("app:clipboard-write", (_e, text: string) => {
    clipboard.writeText(text ?? "");
    return true;
  });

  handleIpc("app:clipboard-read", () => clipboard.readText());

  handleIpc("app:about", () => {
    const { versions, platform, arch } = process;
    return {
      name: "NeroCode",
      version: app.getVersion(),
      electron: versions.electron ?? "",
      chromium: versions.chrome ?? "",
      node: versions.node ?? "",
      v8: versions.v8 ?? "",
      os: `${platform} ${arch}`,
    };
  });

  function toElectronAccelerator(shortcut?: string): string | undefined {
    if (!shortcut) return undefined;
    const acc = shortcut
      .replace(/⇧/g, "Shift+")
      .replace(/⌥/g, "Alt+")
      .replace(/⌃/g, "Control+")
      .replace(/⌘/g, "CmdOrCtrl+");
    return /^[\x00-\x7F]+$/.test(acc) ? acc : undefined;
  }

  handleIpc(
    "app:show-context-menu",
    async (
      event,
      items: Array<{
        id: string;
        label?: string;
        shortcut?: string;
        danger?: boolean;
        disabled?: boolean;
        separator?: boolean;
      }>,
    ) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win || win.isDestroyed()) return null;

      return new Promise<string | null>((resolve) => {
        let resolved = false;
        const menuItems: Electron.MenuItemConstructorOptions[] = items.map(
          (item) => {
            if (item.separator) return { type: "separator" };
            return {
              label: item.label,
              accelerator: toElectronAccelerator(item.shortcut),
              enabled: !item.disabled,
              click: () => {
                resolved = true;
                resolve(item.id);
              },
            };
          },
        );

        const menu = Menu.buildFromTemplate(menuItems);
        menu.popup({
          window: win,
          callback: () => {
            setTimeout(() => {
              if (!resolved) resolve(null);
            }, 100);
          },
        });
      });
    },
  );

  handleIpc("app:show-about", async () => {
    const { versions, platform, arch } = process;
    const detail = [
      `Версия: ${app.getVersion()}`,
      `Electron: ${versions.electron}`,
      `Chromium: ${versions.chrome}`,
      `Node.js: ${versions.node}`,
      `V8: ${versions.v8}`,
      `OS: ${platform} ${arch}`,
    ].join("\n");
    const result = await dialog.showMessageBox(win, {
      type: "info",
      title: "NeroCode",
      message: "NeroCode",
      detail,
      buttons: ["Копировать", "OK"],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (result.response === 0) {
      const { clipboard } = await import("electron");
      clipboard.writeText(detail);
    }
    return true;
  });

  registerFileSystem(win);
  registerTerminal(win);
  registerSettings(ipcMain);
  registerProviders(ipcMain);
  registerMcp(ipcMain);
  registerTranscribe(ipcMain);
  registerAttachmentParser(ipcMain);
  registerSkills(ipcMain);
  registerPluginsIpc(ipcMain);
  registerCrabPluginsIpc();
  registerGithub(ipcMain);
  registerSsh(ipcMain);
  registerRemote(ipcMain);
  registerLsp(ipcMain);
  registerBrowserBridge();
  registerChatsIpc();

  if (isDev && process.env["ELECTRON_RENDERER_URL"]) {
    win.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    win.loadFile(join(__dirname, "../renderer/index.html"));
  }

  return win;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  
  console.log(
    "[Main] Another instance of NeroCode is already running. Exiting process.",
  );
  app.quit();
} else {
  app.on("second-instance", (_e, argv) => {
    const target = pathFromArgv(argv);
    if (agentWindow && !agentWindow.isDestroyed()) {
      if (agentWindow.isMinimized()) agentWindow.restore();
      agentWindow.show();
      agentWindow.focus();
    } else if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
    if (target) deliverOpenPath(target);
  });

  app.on("open-file", (e, p) => {
    e.preventDefault();
    if (app.isReady() && mainWindow) deliverOpenPath(p);
    else pendingMacOpen = p;
  });

  app.whenReady().then(() => {
    
    const initialLang = getGeneralSettings().language || "ru";
    setupAppMenu(initialLang);
    setOnLanguageChanged((newLang) => {
      setupAppMenu(newLang);
    });

    registerAgent(ipcMain);

    handleIpc("editor-window:minimize", () => editorWindow?.minimize());
    handleIpc("editor-window:toggle-maximize", () => {
      if (!editorWindow) return false;
      if (editorWindow.isMaximized()) editorWindow.unmaximize();
      else editorWindow.maximize();
      return editorWindow.isMaximized();
    });
    handleIpc("editor-window:close", () => editorWindow?.close());

    createWindow();


    const initialTarget = pendingMacOpen ?? pathFromArgv(process.argv);
    if (initialTarget) deliverOpenPath(initialTarget);
    pendingMacOpen = null;

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on("before-quit", () => {
  isQuitting = true;
  killAllTerminals();
  killAllLsp();
});

app.on("window-all-closed", () => {
  killAllTerminals();
  killAllLsp();
  if (process.platform !== "darwin") app.quit();
});
