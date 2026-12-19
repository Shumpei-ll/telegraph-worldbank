# Annual unemployment estimates for Telegraph

This read-only service returns World Bank annual unemployment as a percentage of the labor force. It uses the modeled ILO estimate, series [SL.UEM.TOTL.ZS](https://data.worldbank.org/indicator/SL.UEM.TOTL.ZS). The build extracts and indexes the series and retains the release date and attribution. The source page lists [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Historical estimates may change in future releases.

## Public API

[Japan in 2024](https://telegraph-worldbank.shumpei731.workers.dev/macro?indicator=unemployment+rate&country=JPN&year=2024) · [Latest observation for the UK](https://telegraph-worldbank.shumpei731.workers.dev/macro?indicator=unemployment+rate&country=GB) · [Health](https://telegraph-worldbank.shumpei731.workers.dev/healthz) · [Miner descriptor](https://telegraph-worldbank.shumpei731.workers.dev/manifests/macro.yaml)

No API key is required. A request reads a single data release, so `latest` means the newest year for the selected series in that release. Check `data_vintage` and `retrieved_at` before comparing releases.

```sh
curl -fsS 'https://telegraph-worldbank.shumpei731.workers.dev/macro?indicator=unemployment+rate&country=JPN&year=2024'
```

## Example

`GET /macro?indicator=unemployment+rate&country=JP&year=2024` returns **2.5%** for Japan in the 2026-12-16 release. Selected fields from that response follow.

```json
{
  "country": "JPN",
  "country_name": "Japan",
  "year": 2024,
  "indicator": "SL.UEM.TOTL.ZS",
  "rate_pct": 2.5,
  "unit": "percent",
  "data_vintage": "2026-12-16",
  "source_url": "https://data.worldbank.org/indicator/SL.UEM.TOTL.ZS?locations=JP"
}
```

| Query field | Meaning |
| --- | --- |
| `indicator` | Required. Use `unemployment rate` for this series. |
| `country` | Required. An ISO country code, a World Bank code, or a supported country or region name. Some series represent aggregates. |
| `year` | Optional integer from 1960 to 2100. Coverage depends on the series. An omitted year selects the most recent available observation. |

The response is an annual modeled estimate. It may differ from monthly releases and from national estimates. A missing observation does not imply zero unemployment.

## Run locally

Use Python 3.12 or 3.13, uv, curl and Node.js 22.19 or newer.

```sh
uv sync --frozen
uv run --frozen python build.py --refresh
npm ci --ignore-scripts --no-fund --no-audit
npm test
npm run bundle
npm run preview
```

The build fetches the public World Bank CSV archive and creates a local data module. For a saved release, use `python build.py --source PATH` under uv with raw.zip and dataset.json in PATH. ZIP contents and the compiled observations must match. Data and local credentials are excluded from Git. Run `uv run --frozen python build.py --refresh` to fetch a newer release and repeat the tests before publishing. The worker makes no network calls at request time.

Open [the Japan 2024 example](http://127.0.0.1:8751/macro?indicator=unemployment+rate&country=JP&year=2024). Supply an ISO code or a supported World Bank country or region name. Without a year the response identifies the latest available year. With a year it returns exactly that year's value or HTTP 404. Invalid parameters return 400. A missing observation stays missing in the five-year history. The service accepts GET and HEAD only.

## Integration

The single Intent is `MACRO_ECONOMIC_INDICATOR_GENERAL`. The hosted API uses the slug `shumpei-worldbank`. For a separate deployment, configure `PUBLIC_ORIGIN` to its stable HTTPS origin and `MINER_SLUG` to a new unique slug before registering. The YAML-compatible JSON descriptor is served at `/manifests/macro.yaml` and returns 503 until configured. Confirm the exact hosted bytes, test the endpoint and retain the version used for registration. The health check is `/healthz`. The bundle command performs a dry run. No cloud account or credentials are required for local testing.

## Verification

The test suite checks every country-year observation and latest value against the compiled release, and covers unsupported inputs and the manifest configuration. On 19 December 2026 the 16 December release contained 8,211 observations across 235 series including regional aggregates. Another 31 series had no observations. The public endpoint returned 2.5% for Japan in 2024, 3.638% for the United States in 2023, 4.746% for the UK in 2025 and 10.649% for Brazil in 2001. An explicit request for Japan in 1960 returned HTTP 404. These checks cover the API and the data release. Telegraph evaluates registered services separately.
