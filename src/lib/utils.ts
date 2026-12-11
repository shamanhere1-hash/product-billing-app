import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function normalizeSearchText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Case-insensitive fuzzy subsequence match with whitespace normalization.
 * Returns true if every character in `query` appears in `target` in order
 * (not necessarily consecutively). Empty/whitespace-only queries match all items.
 */
export function matchesFuzzySubsequence(target: string, query: string): boolean {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return true;

  const normalizedTarget = normalizeSearchText(target);
  if (!normalizedTarget) return false;

  if (normalizedTarget.includes(normalizedQuery)) return true;

  let queryIndex = 0;
  for (
    let i = 0;
    i < normalizedTarget.length && queryIndex < normalizedQuery.length;
    i++
  ) {
    if (normalizedTarget[i] === normalizedQuery[queryIndex]) {
      queryIndex++;
    }
  }

  return queryIndex === normalizedQuery.length;
}
