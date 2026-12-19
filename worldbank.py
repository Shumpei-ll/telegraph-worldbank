"""Annual World Bank modeled ILO unemployment estimates from a validated release."""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import re
import subprocess
import tempfile
import zipfile
from datetime import UTC, date, datetime
from pathlib import Path

from pycountry import countries as iso_countries

INDICATOR = "SL.UEM.TOTL.ZS"
DOWNLOAD = f"https://api.worldbank.org/v2/en/indicator/{INDICATOR}?downloadformat=csv"
ISO2 = {c.alpha_2: c.alpha_3 for c in iso_countries}
ISO3 = {v: k for k, v in ISO2.items()}
ALIASES = {
    "uk": "GBR",
    "u k": "GBR",
    "britain": "GBR",
    "great britain": "GBR",
    "u s": "USA",
    "u s a": "USA",
    "united states of america": "USA",
    "south korea": "KOR",
    "republic of korea": "KOR",
    "russia": "RUS",
    "vietnam": "VNM",
    "turkey": "TUR",
    "czech republic": "CZE",
    "egypt": "EGY",
    "日本": "JPN",
    "米国": "USA",
    "英国": "GBR",
    "韓国": "KOR",
    "中国": "CHN",
}


def normalize(value):
    return " ".join(re.sub(r"[^\w\s]", " ", value.casefold()).split())


def parse_archive(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        names = [n for n in archive.namelist() if n.startswith(f"API_{INDICATOR}_")]
        if len(names) != 1:
            raise ValueError("Expected one World Bank indicator CSV")
        lines = archive.read(names[0]).decode("utf-8-sig").splitlines()
        vintage = next(
            r[1] for r in csv.reader(lines[:4]) if r and r[0] == "Last Updated Date"
        )
        date.fromisoformat(vintage)
        countries = {}
        for row in csv.DictReader(lines[4:]):
            if row.get("Indicator Code") != INDICATOR:
                raise ValueError("Unexpected indicator")
            values = {}
            for yr, value in row.items():
                if yr and re.fullmatch(r"\d{4}", yr) and value:
                    num = float(value)
                    if not math.isfinite(num) or not 0 <= num <= 100:
                        raise ValueError("Invalid unemployment percentage")
                    values[yr] = num
            countries[row["Country Code"]] = {
                "name": row["Country Name"],
                "values": values,
            }
        if not countries:
            raise ValueError("Empty World Bank CSV")
    return {
        "indicator": INDICATOR,
        "vintage": vintage,
        "source_url": DOWNLOAD,
        "retrieved_at": datetime.now(UTC).isoformat(),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "countries": countries,
    }


def refresh(directory):
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=directory) as temp:
        output = Path(temp) / "download.zip"
        try:
            subprocess.run(
                [
                    "curl",
                    "-4",
                    "-L",
                    "--fail",
                    "--silent",
                    "--show-error",
                    "--connect-timeout",
                    "8",
                    "--max-time",
                    "60",
                    "--retry",
                    "1",
                    DOWNLOAD,
                    "-o",
                    str(output),
                ],
                check=True,
                timeout=135,
            )
            raw = output.read_bytes()
            dataset = parse_archive(raw)
        except (
            OSError,
            ValueError,
            StopIteration,
            zipfile.BadZipFile,
            subprocess.SubprocessError,
        ) as e:
            raise RuntimeError("Could not refresh validated World Bank release") from e
        (directory / "raw.zip").write_bytes(raw)
        stage = directory / "dataset.json.new"
        stage.write_text(json.dumps(dataset, ensure_ascii=False, allow_nan=False))
        stage.replace(directory / "dataset.json")
    return dataset


class WorldBank:
    def __init__(self, directory: Path):
        try:
            self.data = json.loads((Path(directory) / "dataset.json").read_text())
            if self.data["indicator"] != INDICATOR:
                raise ValueError("wrong indicator")
            date.fromisoformat(self.data["vintage"])
            datetime.fromisoformat(self.data["retrieved_at"])
            self.countries = self.data["countries"]
            if not self.countries:
                raise ValueError("empty countries")
            self.names = {}
            for code, row in self.countries.items():
                for year, value in row["values"].items():
                    if (
                        not re.fullmatch(r"\d{4}", year)
                        or isinstance(value, bool)
                        or not isinstance(value, (int, float))
                        or not math.isfinite(value)
                        or not 0 <= value <= 100
                    ):
                        raise ValueError("bad observation")
                self.names[normalize(row["name"])] = code
                self.names[normalize(code)] = code
            self.names.update(
                {normalize(k): v for k, v in ISO2.items() if v in self.countries}
            )
            self.names.update({k: v for k, v in ALIASES.items() if v in self.countries})
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as e:
            raise RuntimeError(
                "World Bank dataset missing or corrupt; run --refresh"
            ) from e

    def answer(self, params: dict[str, str]) -> dict:
        indicator = params.get("indicator", "")
        if not isinstance(indicator, str) or normalize(indicator) not in {
            "unemployment rate",
            normalize(INDICATOR),
        }:
            raise ValueError(
                "Supported indicator is unemployment rate (SL.UEM.TOTL.ZS)"
            )
        country = params.get("country", "")
        if not isinstance(country, str) or not country.strip():
            raise ValueError("country is required")
        code = self.names.get(normalize(country))
        if not code:
            raise LookupError(f"Unknown or unsupported country identifier: {country}")
        row = self.countries[code]
        if not row["values"]:
            raise LookupError(
                f"No modeled ILO unemployment observations for {row['name']}"
            )
        year = params.get("year")
        if year is None or year == "":
            selected = max(row["values"], key=int)
        elif (
            isinstance(year, bool)
            or not re.fullmatch(r"\d{4}", str(year))
            or not 1960 <= int(year) <= 2100
        ):
            raise ValueError("year must be an integer from 1960 through 2100")
        else:
            selected = str(year)
        if selected not in row["values"]:
            raise LookupError(
                f"No observation for {code} in {selected}; requested year is never substituted"
            )
        number = row["values"][selected]
        source = f"https://data.worldbank.org/indicator/{INDICATOR}?locations={ISO3.get(code, code)}"
        return {
            "rate_pct": number,
            "annual_history": {
                str(y): row["values"].get(str(y))
                for y in range(max(1960, int(selected) - 4), int(selected) + 1)
            },
            "country": code,
            "country_name": row["name"],
            "year": int(selected),
            "indicator": INDICATOR,
            "unit": "percent",
            "source": source,
            "source_url": source,
            "download_url": DOWNLOAD,
            "data_vintage": self.data["vintage"],
            "retrieved_at": self.data["retrieved_at"],
            "license": "CC BY 4.0",
            "source_organization": "World Bank / ILO",
            "answer": f"The ILO modeled unemployment rate for {row['name']} ({code}) in {selected} was {number}% of the total labor force. World Bank indicator {INDICATOR}, release {self.data['vintage']}. This is an annual modeled estimate.",
        }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", type=Path, required=True)
    result = refresh(parser.parse_args().refresh)
    print(
        json.dumps(
            {
                "vintage": result["vintage"],
                "countries": len(result["countries"]),
                "observations": sum(
                    len(r["values"]) for r in result["countries"].values()
                ),
            }
        )
    )
