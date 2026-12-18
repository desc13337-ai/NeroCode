import type { Lang } from "../../i18n/translations";

export interface PluginLocaleValue {
  displayName?: string;
  description?: string;
}

function normalizeLocaleCode(value: string): string {
  return value.trim().toLowerCase().replace(/_/g, "-");
}

export function resolveSelectedPluginLocale<T>(
  localizations: Record<string, T> | undefined,
  lang: Lang,
): T | undefined {
  const entries = Object.entries(localizations ?? {});
  const requested = normalizeLocaleCode(lang);
  const base = requested.split("-")[0];
  return (
    entries.find(([key]) => normalizeLocaleCode(key) === requested)?.[1] ??
    entries.find(
      ([key]) => normalizeLocaleCode(key).split("-")[0] === base,
    )?.[1]
  );
}

const languageScripts: Partial<Record<Lang, RegExp>> = {
  ru: /\p{Script=Cyrillic}/u,
  zh: /\p{Script=Han}/u,
  hi: /\p{Script=Devanagari}/u,
  ar: /\p{Script=Arabic}/u,
  bn: /\p{Script=Bengali}/u,
};

const nonLatinScripts =
  /\p{Script=Cyrillic}|\p{Script=Han}|\p{Script=Devanagari}|\p{Script=Arabic}|\p{Script=Bengali}/u;

/**
 * Resolves the description shown for the selected UI language.
 *
 * Order: the localization for the selected language, then the English
 * localization, then the author's canonical `description`. Text is never
 * discarded here - a description in another language is far more useful than
 * the "no description" placeholder, and dropping it was why every plugin
 * looked undocumented in non-English UI languages.
 */
export function descriptionForSelectedLanguage(
  localized: string | null | undefined,
  canonical: string | null | undefined,
  lang: Lang,
  localizations?: Record<string, PluginLocaleValue>,
): string {
  const selected = localized?.trim() ?? "";
  if (selected) return selected;

  if (lang !== "en") {
    const english = resolveSelectedPluginLocale(localizations, "en");
    const englishDescription = english?.description?.trim() ?? "";
    if (englishDescription) return englishDescription;
  }

  return canonical?.trim() ?? "";
}

/**
 * Tags a description that has no localization for the selected language, so a
 * Latin fallback renders with the Latin font stack instead of the font chosen
 * for the UI language. Returns undefined when the text already matches the UI
 * language's script, or when its script is neither.
 */
export function descriptionLanguageTag(
  text: string | null | undefined,
  lang: Lang,
): string | undefined {
  const script = languageScripts[lang];
  if (!script) return undefined;
  const value = text?.trim() ?? "";
  if (!value || script.test(value)) return undefined;
  return nonLatinScripts.test(value) ? undefined : "en";
}
