import type { Lang } from "../../i18n/translations";

export interface PluginMetadataCopy {
  noDescription: string;
  runWithPlugin: string;
  components: {
    commands: string;
    agents: string;
    hooks: string;
    mcpServers: string;
    lspServers: string;
  };
}

const copies: Record<Lang, PluginMetadataCopy> = {
  en: {
    noDescription: "No description provided.",
    runWithPlugin: "Run {command} with this plugin",
    components: {
      commands: "commands",
      agents: "agents",
      hooks: "hooks",
      mcpServers: "MCP servers",
      lspServers: "LSP servers",
    },
  },
  ru: {
    noDescription: "Описание не указано.",
    runWithPlugin: "Запустить {command} с этим плагином",
    components: {
      commands: "команды",
      agents: "агенты",
      hooks: "хуки",
      mcpServers: "MCP-серверы",
      lspServers: "LSP-серверы",
    },
  },
  zh: {
    noDescription: "未提供描述。",
    runWithPlugin: "使用此插件运行 {command}",
    components: {
      commands: "命令",
      agents: "代理",
      hooks: "钩子",
      mcpServers: "MCP 服务器",
      lspServers: "LSP 服务器",
    },
  },
  hi: {
    noDescription: "कोई विवरण उपलब्ध नहीं है।",
    runWithPlugin: "इस प्लगइन के साथ {command} चलाएँ",
    components: {
      commands: "कमांड",
      agents: "एजेंट",
      hooks: "हुक",
      mcpServers: "MCP सर्वर",
      lspServers: "LSP सर्वर",
    },
  },
  es: {
    noDescription: "No se proporcionó ninguna descripción.",
    runWithPlugin: "Ejecutar {command} con este plugin",
    components: {
      commands: "comandos",
      agents: "agentes",
      hooks: "hooks",
      mcpServers: "servidores MCP",
      lspServers: "servidores LSP",
    },
  },
  fr: {
    noDescription: "Aucune description fournie.",
    runWithPlugin: "Exécuter {command} avec ce plugin",
    components: {
      commands: "commandes",
      agents: "agents",
      hooks: "hooks",
      mcpServers: "serveurs MCP",
      lspServers: "serveurs LSP",
    },
  },
  ar: {
    noDescription: "لم يتم تقديم وصف.",
    runWithPlugin: "تشغيل {command} باستخدام هذه الإضافة",
    components: {
      commands: "أوامر",
      agents: "وكلاء",
      hooks: "خطافات",
      mcpServers: "خوادم MCP",
      lspServers: "خوادم LSP",
    },
  },
  bn: {
    noDescription: "কোনো বিবরণ দেওয়া হয়নি।",
    runWithPlugin: "এই প্লাগইন দিয়ে {command} চালান",
    components: {
      commands: "কমান্ড",
      agents: "এজেন্ট",
      hooks: "হুক",
      mcpServers: "MCP সার্ভার",
      lspServers: "LSP সার্ভার",
    },
  },
  pt: {
    noDescription: "Nenhuma descrição fornecida.",
    runWithPlugin: "Executar {command} com este plugin",
    components: {
      commands: "comandos",
      agents: "agentes",
      hooks: "hooks",
      mcpServers: "servidores MCP",
      lspServers: "servidores LSP",
    },
  },
  id: {
    noDescription: "Deskripsi tidak tersedia.",
    runWithPlugin: "Jalankan {command} dengan plugin ini",
    components: {
      commands: "perintah",
      agents: "agen",
      hooks: "hook",
      mcpServers: "server MCP",
      lspServers: "server LSP",
    },
  },
};

export function pluginMetadataCopy(lang: Lang): PluginMetadataCopy {
  return copies[lang] ?? copies.en;
}

export function fillPluginMetadataCopy(
  value: string,
  variables: Record<string, string>,
): string {
  return value.replace(/\{(\w+)\}/g, (_match, key: string) =>
    variables[key] === undefined ? `{${key}}` : variables[key],
  );
}
