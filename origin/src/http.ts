import { z } from "zod";
import {
  countPrimes,
  lookupCountry,
  primeLimit,
  searchCountries,
  searchQuery
} from "./catalog";

const computeBody = z.object({ limit: primeLimit });

function error(
  status: number,
  message: string,
  headers?: HeadersInit
): Response {
  return Response.json({ error: message }, { status, headers });
}

/** Cheap: a single map read. */
function lookup(code: string): Response {
  const country = lookupCountry(code);
  return country ? Response.json(country) : error(404, "unknown country code");
}

/** Mid-priced: a scan over the dataset. */
function search(params: URLSearchParams): Response {
  const query = searchQuery.safeParse(params.get("q"));
  if (!query.success) return error(400, "q must be 1-64 characters");
  return Response.json({
    query: query.data,
    results: searchCountries(query.data)
  });
}

/** Expensive: CPU-bound. */
async function compute(request: Request): Promise<Response> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return error(400, "body must be JSON");
  }
  const body = computeBody.safeParse(json);
  if (!body.success) return error(400, z.prettifyError(body.error));
  return Response.json(countPrimes(body.data.limit));
}

export { compute, lookup, search };
