import assert from "node:assert/strict";
import test from "node:test";
import service from "./worker.mjs";
import data from "./generated.json" with { type: "json" };

const call = (path, env = {}, method = "GET") =>
  service.fetch(new Request("https://test.example" + path, { method }), env);
const sample = "/macro?indicator=unemployment+rate&country=JP";
test("Japan, explicit year and latest, with source and units", async () => {
  const response = await call(sample + "&year=2024");
  const row = await response.json();
  assert.equal(response.status, 200);
  assert.equal(row.rate_pct, data.countries.JPN.values["2024"]);
  assert.equal(row.year, 2024);
  assert.equal(row.unit, "percent");
  assert.equal(row.country, "JPN");
  assert.equal(row.indicator, data.indicator);
  assert.equal(row.annual_history["2024"], row.rate_pct);
  assert.equal(row.annual_history["2025"], undefined);
  const latest = await (await call(sample)).json();
  assert.equal(
    latest.year,
    Math.max(...Object.keys(data.countries.JPN.values)),
  );
});
test("Unavailable, invalid, repeated and out-of-scope inputs", async () => {
  for (const [path, status] of [
    [sample + "&year=1960", 404],
    [sample + "&year=2100", 404],
    [sample + "&country=BR", 400],
    [sample + "&year=", 400],
    ["/macro?country=JP", 400],
    ["/filings", 404],
    ["/manifests/filings.yaml", 404],
    ["/macro?country=Atlantis&indicator=unemployment+rate", 404],
  ]) {
    const r = await call(path);
    assert.equal(r.status, status, path);
    assert.deepEqual(Object.keys(await r.json()), ["error"]);
  }
});
test("GET and HEAD only", async () => {
  const head = await call(sample, {}, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await call(sample, {}, "POST")).status, 405);
});
test("Descriptor uses only configured origin and slug", async () => {
  const path = "/manifests/macro.yaml";
  assert.equal((await call(path)).status, 503);
  const env = {
    PUBLIC_ORIGIN: "https://miner.example",
    MINER_SLUG: "unemployment-sample",
  };
  const doc = await (await call(path, env)).json();
  assert.equal(doc.base_url, env.PUBLIC_ORIGIN);
  assert.equal(doc.slug, env.MINER_SLUG);
  assert.deepEqual(doc.semantics.supported_intents, [
    "MACRO_ECONOMIC_INDICATOR_GENERAL",
  ]);
  assert.equal(
    (await call(path, { ...env, PUBLIC_ORIGIN: "http://miner.example" }))
      .status,
    503,
  );
});

test("All published annual observations and latest values in the built release", async () => {
  let covered = 0;
  let observations = 0;
  for (const [code, row] of Object.entries(data.countries)) {
    const route =
      "/macro?indicator=unemployment+rate&country=" + encodeURIComponent(code);
    const dates = Object.keys(row.values);
    const latest = await call(route);
    if (!dates.length) {
      assert.equal(latest.status, 404, code);
      continue;
    }
    covered++;
    const latestRow = await latest.json();
    const last = Math.max(...dates.map(Number));
    assert.equal(latestRow.country, code);
    assert.equal(latestRow.year, last);
    assert.equal(latestRow.rate_pct, row.values[last]);
    for (const [year, expected] of Object.entries(row.values)) {
      const response = await call(route + "&year=" + year);
      assert.equal(response.status, 200, code + " " + year);
      const value = await response.json();
      assert.equal(value.country, code);
      assert.equal(value.year, Number(year));
      assert.equal(value.rate_pct, expected);
      assert.equal(value.data_vintage, data.vintage);
      assert.equal(value.annual_history[year], expected);
      observations++;
    }
  }
  assert.ok(covered > 0 && observations > 0);
  console.log(
    "Series with observations",
    covered,
    "Annual observations",
    observations,
  );
});

test("Single allowed indicator is described without the unsupported array descriptor", async () => {
  const response = await call("/manifests/macro.yaml", {
    PUBLIC_ORIGIN: "https://miner.example",
    MINER_SLUG: "annual-sample",
  });
  const doc = await response.json();
  const field = doc.endpoints[0].params.query.required.find(
    (param) => param.name === "indicator",
  );
  assert.equal(field.type, "string");
  assert.match(field.description, /"unemployment rate"/);
  assert.equal(field.accepted_fields, undefined);
});
