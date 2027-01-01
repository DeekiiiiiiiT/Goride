import { namesOf, plainName } from "@roam/roam-shared";
import type { Company } from "./logosApi";

/** Words people and websites put in a logo's file name that are not the company. */
const EXTRA = new Set("logo logos logotype icon icons brand official emblem symbol badge mark wordmark vector transparent background bg hd png svg jpg jpeg webp rgb cmyk color colour full horizontal vertical square new copy final download image img jamaica ja jm ltd limited the white black".split(" "));

/** "toyota-logo-2020.png" → Toyota. Only a whole name counts, so "first-global.png" is never the gas station called First. */
export function companyForFile(fileName: string, companies: Company[]): Company | null {
  const words = fileName.replace(/\.[a-z0-9]+$/i, "").replace(/([a-z])([A-Z])/g, "$1 $2").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const kept = words.filter((word) => !EXTRA.has(word.toLowerCase()) && !/^\d+(x\d+)?(px)?$/i.test(word));
  for (const tried of [words, kept]) {
    const name = plainName(tried.join(""));
    const found = name ? companies.filter((company) => namesOf(company).includes(name)) : [];
    if (found.length === 1) return found[0];
    if (found.length > 1) return null; // Two companies share it: a person picks.
  }
  return null;
}
