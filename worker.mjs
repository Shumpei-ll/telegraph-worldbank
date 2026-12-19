import data from "./generated.json" with { type: "json" };
import template from "./macro.json" with { type: "json" };

class InputError extends Error {}
class MissingError extends Error {}
const normal = (s) =>
  s
    .toLowerCase()
    .replaceAll("ß", "ss")
    .replaceAll("ς", "σ")
    .replace(/[^\p{L}\p{N}_\s]/gu, " ")
    .trim()
    .replace(/\s+/gu, " ");
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const fail = (text) => {
  throw new InputError(text);
};
function parameters(query) {
  if (Array.from(query).length > 2048) fail("Query too long");
  const fields = query ? query.split("&") : [];
  if (fields.length > 8) fail("Max number of fields exceeded");
  const args = {};
  for (const field of fields) {
    const split = field.indexOf("=");
    if (split < 0) fail("bad query field");
    let key, value;
    try {
      // Python unquote leaves malformed percent escapes literal, but rejects bad UTF-8.
      const decode = (v) =>
        decodeURIComponent(
          v.replace(/\+/g, " ").replace(/%(?![0-9a-f]{2})/gi, "%25"),
        );
      key = decode(field.slice(0, split));
      value = decode(field.slice(split + 1));
    } catch {
      fail("Invalid query encoding");
    }
    if (own(args, key) || !["country", "indicator", "year"].includes(key))
      fail("Unexpected or repeated parameter");
    if (
      !value.trim() ||
      Array.from(value).length > 250 ||
      /[\p{C}\p{Zl}\p{Zp}]/u.test(value) ||
      /[\p{Zs}]/u.test(value.replaceAll(" ", ""))
    )
      fail("Invalid value for " + key);
    args[key] = value.trim();
  }
  const missing = ["country", "indicator"].filter((k) => !own(args, k));
  if (missing.length) fail("Required: " + missing.join(", "));
  return args;
}
function answer(args) {
  if (
    !["unemployment rate", normal("SL.UEM.TOTL.ZS")].includes(
      normal(args.indicator ?? ""),
    )
  )
    fail("Supported indicator is unemployment rate (SL.UEM.TOTL.ZS)");
  if (!args.country?.trim()) fail("country is required");
  const code = data.names[normal(args.country)];
  if (!code || !own(data.countries, code))
    throw new MissingError(
      "Unknown or unsupported country identifier: " + args.country,
    );
  const row = data.countries[code],
    years = Object.keys(row.values);
  if (!years.length)
    throw new MissingError(
      "No modeled ILO unemployment observations for " + row.name,
    );
  const selected = args.year ?? String(Math.max(...years.map(Number)));
  if (
    !/^\d{4}$/.test(selected) ||
    Number(selected) < 1960 ||
    Number(selected) > 2100
  )
    fail("year must be an integer from 1960 through 2100");
  if (!own(row.values, selected))
    throw new MissingError(
      "No observation for " +
        code +
        " in " +
        selected +
        "; requested year is never substituted",
    );
  const number = row.values[selected];
  if (
    typeof number !== "number" ||
    !Number.isFinite(number) ||
    number < 0 ||
    number > 100
  )
    throw new Error("Invalid source data");
  const source =
    "https://data.worldbank.org/indicator/SL.UEM.TOTL.ZS?locations=" +
    (data.iso3[code] ?? code);
  const annual_history = {};
  for (let y = Math.max(1960, Number(selected) - 4); y <= Number(selected); y++)
    annual_history[String(y)] = row.values[String(y)] ?? null;
  return {
    rate_pct: number,
    annual_history,
    country: code,
    country_name: row.name,
    year: Number(selected),
    indicator: "SL.UEM.TOTL.ZS",
    unit: "percent",
    source,
    source_url: source,
    download_url: data.source_url,
    data_vintage: data.vintage,
    retrieved_at: data.retrieved_at,
    license: "CC BY 4.0",
    source_organization: "World Bank / ILO",
    answer: `The ILO modeled unemployment rate for ${row.name} (${code}) in ${selected} was ${number}% of the total labor force. World Bank indicator SL.UEM.TOTL.ZS, release ${data.vintage}. This is an annual modeled estimate.`,
  };
}
function descriptor(env) {
  const base = env.PUBLIC_ORIGIN,
    slug = env.MINER_SLUG;
  if (
    typeof base !== "string" ||
    !/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?\/?$/.test(base)
  )
    fail("Expected an HTTPS origin without credentials or paths");
  const url = new URL(base);
  if (
    !url.hostname ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    fail("Expected an HTTPS origin without credentials or paths");
  if (
    typeof slug !== "string" ||
    slug.includes("--") ||
    !/^[a-z][a-z0-9-]{1,61}[a-z0-9]$/.test(slug)
  )
    fail("Invalid Miner slug");
  return JSON.stringify(template)
    .replaceAll("__BASE_URL__", base.replace(/\/$/, ""))
    .replaceAll("__SLUG__", slug);
}
export default {
  async fetch(request, env = {}) {
    const head = request.method === "HEAD";
    const send = (
      value,
      status = 200,
      mime = "application/json; charset=utf-8",
    ) => {
      const body = typeof value === "string" ? value : JSON.stringify(value);
      const headers = {
        "Content-Type": mime,
        "Content-Length": String(new TextEncoder().encode(body).length),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      };
      if (status === 405) headers.Allow = "GET, HEAD";
      return new Response(head ? null : body, { status, headers });
    };
    if (!["GET", "HEAD"].includes(request.method))
      return send({ error: "GET required" }, 405);
    const url = new URL(request.url);
    if (url.pathname === "/healthz")
      return send({ status: "ready", routes: ["/macro"] });
    if (url.pathname === "/")
      return send({
        name: "World Bank annual unemployment",
        source: "World Bank / ILO",
        license: "CC BY 4.0",
        vintage: data.vintage,
        example: "/macro?indicator=unemployment%20rate&country=JP&year=2024",
      });
    if (url.pathname === "/manifests/macro.yaml") {
      if (!env.PUBLIC_ORIGIN || !env.MINER_SLUG)
        return send({ error: "Public manifest is not configured" }, 503);
      try {
        return send(descriptor(env), 200, "application/yaml");
      } catch {
        return send({ error: "Invalid public manifest configuration" }, 503);
      }
    }
    if (url.pathname !== "/macro")
      return send({ error: "No such endpoint" }, 404);
    try {
      return send(answer(parameters(url.search.slice(1))));
    } catch (error) {
      if (error instanceof InputError)
        return send({ error: error.message }, 400);
      if (error instanceof MissingError)
        return send({ error: error.message }, 404);
      return send({ error: "Source temporarily unavailable" }, 503);
    }
  },
};
