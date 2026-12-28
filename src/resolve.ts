import type { Element, Screen } from "./screen.js";
import { fingerprint } from "./screen.js";

export type Resolution =
  | { status: "found"; element: Element; moved: boolean }
  | { status: "gone"; reason: string }
  | { status: "ambiguous"; reason: string };

const sameBounds = (a: Element, b: Element) =>
  a.bounds.left === b.bounds.left && a.bounds.top === b.bounds.top &&
  a.bounds.right === b.bounds.right && a.bounds.bottom === b.bounds.bottom;

/**
 * Finds an element from an earlier screen on the current one.
 * It matches on what the element is, never only on where it was,
 * and gives up instead of guessing when two elements fit equally well.
 */
export function resolve(target: Element, before: Screen, now: Screen): Resolution {
  if (before.app !== now.app) {
    return { status: "gone", reason: `The app changed from ${before.app} to ${now.app}.` };
  }
  if (fingerprint(before) === fingerprint(now)) {
    const element = now.elements.find((e) => e.ref === target.ref);
    if (element) return { status: "found", element, moved: false };
  }
  if (!target.name && !target.id) {
    return { status: "gone", reason: "The screen changed and this element has no text or id to find it by." };
  }
  const matches = now.elements.filter((e) =>
    e.name === target.name && e.id === target.id && e.type === target.type && e.clickable === target.clickable);
  if (matches.length === 0) return { status: "gone", reason: `"${target.label || target.id}" is no longer on screen.` };

  const exact = matches.filter((e) => e.label === target.label);
  const pool = exact.length > 0 ? exact : matches;
  if (pool.length > 1) {
    return { status: "ambiguous", reason: `${pool.length} elements now match "${target.label || target.id}".` };
  }
  const element = pool[0]!;
  return { status: "found", element, moved: !sameBounds(element, target) };
}

const RISKY = /\b(pay|buy|purchase|order|checkout|transfer|send|post|publish|delete|remove|erase|reset|uninstall|log ?out|sign ?out)\b/i;
export const isRisky = (e: Element) => RISKY.test(`${e.label} ${e.id.split("/").pop()?.replace(/_/g, " ") ?? ""}`);
