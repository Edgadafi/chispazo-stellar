/**
 * Idioma de la petición. El español es el valor por defecto.
 * Los hashes, ids y secretos no se traducen.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export type Lang = "es" | "en";

const store = new AsyncLocalStorage<Lang>();

export function parseLang(_header: string | string[] | undefined, explicit?: string | string[]): Lang {
  const rawExplicit = Array.isArray(explicit) ? explicit[0] : explicit;
  if (rawExplicit?.trim().toLowerCase().startsWith("en")) return "en";
  return "es";
}

export function runWithLang<T>(lang: Lang, work: () => T): T {
  return store.run(lang, work);
}

export function currentLang(): Lang {
  return store.getStore() || "es";
}

export function t(es: string, en: string): string {
  return currentLang() === "en" ? en : es;
}

export function localeTag(): string {
  return currentLang() === "en" ? "en-US" : "es-MX";
}
