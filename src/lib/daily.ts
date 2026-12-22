import wordsData from '../data/words.json';
import conceptsData from '../data/concepts.json';
import legacyConceptsData from '../data/concepts-legacy.json';
import { addDays, daysBetween } from './dates';

export interface Word {
  id: string;
  word: string;
  pronunciation: string;
  partOfSpeech: string;
  definition: string;
  example: string;
}

export interface Reading {
  title: string;
  author?: string;
  year?: number;
  url?: string;
}

export interface Concept {
  id: string;
  title: string;
  field: string;
  originator?: string;
  explanation: string;
  example?: string;
  counterpoint?: string;
  whyItMatters: string;
  relatedConcepts?: string[];
  furtherReading?: Reading[];
  legacy?: boolean; // from the original bank (archive days before the upgrade)
}

export const WORDS = wordsData as Word[];
export const CONCEPTS = conceptsData as Concept[];
export const CONCEPT_BY_ID = new Map(CONCEPTS.map((c) => [c.id, c]));
const LEGACY_CONCEPTS = legacyConceptsData as Concept[];
export const WORD_BY_ID = new Map(WORDS.map((w) => [w.id, w]));

// Day 0 of the rotation. Changing this shifts which item each date shows.
const EPOCH = '2025-01-01';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const permCache = new Map<string, number[]>();

/** A deterministic shuffle of 0..n-1 for a given cycle. */
function permutation(n: number, cycle: number, salt: number): number[] {
  const key = `${n}:${cycle}:${salt}`;
  const hit = permCache.get(key);
  if (hit) return hit;
  const rand = mulberry32(cycle * 2654435761 + salt);
  const arr = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  permCache.set(key, arr);
  return arr;
}

/**
 * Pick an item for a date. Each "cycle" of n days walks through a fresh shuffle
 * of the whole bank, so nothing repeats until every item has been shown once.
 */
function pick<T>(bank: T[], date: string, salt: number): T {
  const n = bank.length;
  const day = Math.max(0, daysBetween(EPOCH, date));
  const cycle = Math.floor(day / n);
  return bank[permutation(n, cycle, salt)[day % n]];
}

export function wordForDate(date: string): Word {
  return pick(WORDS, date, 17);
}

/**
 * The concept the original app showed on a date (fixed rotation over the old bank).
 * Only used to fill in archive days from before the concept upgrade.
 */
export function legacyConceptForDate(date: string): Concept {
  return pick(LEGACY_CONCEPTS, date, 91);
}

/** Every date from start to end inclusive, newest first. */
export function datesBack(start: string, end: string): string[] {
  const out: string[] = [];
  const n = daysBetween(start, end);
  for (let i = 0; i <= n; i++) out.push(addDays(end, -i));
  return out;
}
