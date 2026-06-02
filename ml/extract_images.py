"""
Extract item images from Hugging Face parquet files into images/<item_id>.jpg.
Reads all parquet files under data/ and deduplicates by item_id.
"""
import sys
from pathlib import Path

import pandas as pd

POLYVORE_ROOT = Path(__file__).parent / "polyvore_outfits"
IMAGES_DIR    = POLYVORE_ROOT / "images"
DATA_DIR      = POLYVORE_ROOT / "data"

def extract():
    IMAGES_DIR.mkdir(exist_ok=True)

    parquet_files = list(DATA_DIR.rglob("*.parquet"))
    if not parquet_files:
        print(f"[ERROR] No parquet files found under {DATA_DIR}")
        sys.exit(1)

    print(f"Found {len(parquet_files)} parquet file(s):")
    for p in parquet_files:
        print(f"  {p}")

    seen = set()
    total_written = 0
    total_skipped = 0

    for pf in parquet_files:
        print(f"\nProcessing {pf.name} ...")
        df = pd.read_parquet(pf, columns=["item_id", "image"])
        n = len(df)

        for i, (_, row) in enumerate(df.iterrows()):
            if i % 5000 == 0:
                print(f"  {i:>6}/{n}  written={total_written}  skipped={total_skipped}", end="\r")

            item_id  = str(row["item_id"])
            img_data = row["image"]

            if item_id in seen:
                total_skipped += 1
                continue
            seen.add(item_id)

            # image column is a dict {"bytes": b"...", "path": ...}
            raw_bytes = img_data.get("bytes") if isinstance(img_data, dict) else img_data
            if not raw_bytes:
                total_skipped += 1
                continue

            out_path = IMAGES_DIR / f"{item_id}.jpg"
            out_path.write_bytes(raw_bytes)
            total_written += 1

        print(f"  Done — {n} rows processed                        ")

    print(f"\nExtraction complete.")
    print(f"  Images written : {total_written:,}")
    print(f"  Duplicates skipped : {total_skipped:,}")
    print(f"  Output folder  : {IMAGES_DIR}")

if __name__ == "__main__":
    extract()
