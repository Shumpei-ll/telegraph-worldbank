"""Build the data module using a validated World Bank source ZIP."""

import argparse
import hashlib
import json
from pathlib import Path

from worldbank import ISO3, WorldBank, parse_archive, refresh

ROOT = Path(__file__).resolve().parent


def build(source: Path):
    wb = WorldBank(source)
    raw = (source / "raw.zip").read_bytes()
    original = parse_archive(raw)
    if wb.data["sha256"] != hashlib.sha256(raw).hexdigest() or any(
        wb.data[k] != original[k] for k in ["source_url", "vintage", "countries"]
    ):
        raise ValueError("Source ZIP does not match the compiled data")
    data = {**wb.data, "names": wb.names, "iso3": ISO3}
    encoded = json.dumps(
        data, ensure_ascii=False, allow_nan=False, separators=(",", ":")
    )
    output = ROOT / "generated.json"
    output.write_text(encoded)
    print(
        wb.data["vintage"], len(wb.countries), "series", output.stat().st_size, "bytes"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--source", type=Path)
    group.add_argument("--refresh", action="store_true")
    args = parser.parse_args()
    folder = args.source or ROOT / "raw"
    if args.refresh:
        refresh(folder)
    build(folder)
