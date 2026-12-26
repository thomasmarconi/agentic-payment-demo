/** The origin's business logic, shared by the HTTP routes and the MCP tools. */
import { z } from "zod";

export interface Country {
  code: string;
  name: string;
  capital: string;
  currency: string;
}

const COUNTRIES: readonly Country[] = [
  { code: "BR", name: "Brazil", capital: "Brasília", currency: "BRL" },
  { code: "CA", name: "Canada", capital: "Ottawa", currency: "CAD" },
  { code: "CH", name: "Switzerland", capital: "Bern", currency: "CHF" },
  { code: "DE", name: "Germany", capital: "Berlin", currency: "EUR" },
  { code: "FR", name: "France", capital: "Paris", currency: "EUR" },
  { code: "GB", name: "United Kingdom", capital: "London", currency: "GBP" },
  { code: "IN", name: "India", capital: "New Delhi", currency: "INR" },
  { code: "JP", name: "Japan", capital: "Tokyo", currency: "JPY" },
  { code: "KE", name: "Kenya", capital: "Nairobi", currency: "KES" },
  { code: "PT", name: "Portugal", capital: "Lisbon", currency: "EUR" },
  { code: "US", name: "United States", capital: "Washington, D.C.", currency: "USD" },
];

const BY_CODE = new Map(COUNTRIES.map((country) => [country.code, country]));

export function lookupCountry(code: string): Country | undefined {
  return BY_CODE.get(code.toUpperCase());
}

export const searchQuery = z.string().trim().min(1).max(64);

/** Case-insensitive substring match on name, capital, and currency. */
export function searchCountries(query: string): Country[] {
  const needle = query.toLowerCase();
  return COUNTRIES.filter(({ name, capital, currency }) =>
    [name, capital, currency].some((field) => field.toLowerCase().includes(needle)),
  );
}

/** Bounds CPU time and the sieve's memory (one byte per candidate). */
export const MAX_PRIME_LIMIT = 5_000_000;

export const primeLimit = z.number().int().min(2).max(MAX_PRIME_LIMIT);

/** Sieve of Eratosthenes over [2, limit]. */
export function countPrimes(limit: number): { limit: number; count: number; largest: number } {
  const composite = new Uint8Array(limit + 1);
  let count = 0;
  let largest = 2;
  for (let n = 2; n <= limit; n++) {
    if (composite[n]) continue;
    count++;
    largest = n;
    for (let multiple = n * n; multiple <= limit; multiple += n) composite[multiple] = 1;
  }
  return { limit, count, largest };
}
