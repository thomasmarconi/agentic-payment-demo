import { z } from "zod";
import { countPrimes, lookupCountry, primeLimit, searchCountries, searchQuery } from "./catalog";

const computeBody = z.object({ limit: primeLimit });

function error(status: number, message: string, headers?: HeadersInit): Response {
  return Response.json({ error: message }, { status, headers });
}

function methodNotAllowed(allow: "GET" | "POST"): Response {
  return error(405, "method not allowed", { Allow: allow });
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
  return Response.json({ query: query.data, results: searchCountries(query.data) });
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

export function handleApi(request: Request, url: URL): Response | Promise<Response> {
  const { pathname } = url;

  const code = /^\/lookup\/([^/]+)$/.exec(pathname)?.[1];
  if (code !== undefined) return request.method === "GET" ? lookup(code) : methodNotAllowed("GET");

  if (pathname === "/search") {
    return request.method === "GET" ? search(url.searchParams) : methodNotAllowed("GET");
  }
  if (pathname === "/compute") {
    return request.method === "POST" ? compute(request) : methodNotAllowed("POST");
  }
  return error(404, "not found");
}
