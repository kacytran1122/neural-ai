"""
Pre-compute CLIP features for all Polyvore images in batches.
Runs CLIP on GPU with batch_size=128, keeping GPU utilization high.
Much faster than the lazy per-image caching done during training.

Usage:
    python ml/build_clip_cache.py
    python ml/build_clip_cache.py --batch-size 256   # if VRAM allows
"""

import argparse
import os
import sys
import time
from pathlib import Path

import numpy as np
import torch
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from polyvore_dataset import (
    FEATURE_CACHE_PATH,
    POLYVORE_ROOT,
    color_features,
    load_clip,
    category_name_to_id,
    one_hot_category,
    load_item_metadata,
    NUM_CATEGORIES,
)

def build_cache(batch_size: int = 128) -> None:
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Device : {device}")

    images_dir = POLYVORE_ROOT / "images"
    if not images_dir.exists():
        print(f"[ERROR] images/ not found at {images_dir}")
        sys.exit(1)

    all_jpgs = sorted(images_dir.glob("*.jpg"))
    print(f"Found {len(all_jpgs):,} images")

    # Load existing cache so we skip already-computed items
    cache: dict = {}
    if FEATURE_CACHE_PATH.exists():
        cache = torch.load(FEATURE_CACHE_PATH, map_location="cpu", weights_only=False)
        print(f"Loaded existing cache: {len(cache):,} entries")

    # Filter to only images not yet cached
    todo = [p for p in all_jpgs if p.stem not in cache]
    print(f"To compute: {len(todo):,}  (skipping {len(all_jpgs) - len(todo):,} cached)")
    if not todo:
        print("Cache already complete.")
        return

    clip_model, preprocess = load_clip()
    clip_model.eval()
    metadata = load_item_metadata()

    total   = len(todo)
    written = 0
    t0      = time.time()

    for start in range(0, total, batch_size):
        batch_paths = todo[start : start + batch_size]

        images, item_ids, categories = [], [], []
        for p in batch_paths:
            try:
                img = Image.open(p).convert("RGB")
                images.append(img)
                item_ids.append(p.stem)
                meta = metadata.get(p.stem, {})
                cat  = meta.get("semantic_category", "accessory")
                if not isinstance(cat, str):
                    from polyvore_dataset import ID_TO_CATEGORY
                    cat = ID_TO_CATEGORY.get(int(cat) % NUM_CATEGORIES, "accessory")
                categories.append(cat)
            except Exception:
                cache[p.stem] = None

        if not images:
            continue

        # Batch CLIP inference — keeps GPU busy
        with torch.no_grad():
            tensors = torch.stack([preprocess(img) for img in images]).to(device)
            clip_feats = clip_model.encode_image(tensors).float().cpu().numpy()
            norms = np.linalg.norm(clip_feats, axis=1, keepdims=True)
            clip_feats = clip_feats / (norms + 1e-8)

        for i, (item_id, img, cat, clip_feat) in enumerate(
            zip(item_ids, images, categories, clip_feats)
        ):
            color_feat = color_features(img)
            cat_id     = category_name_to_id(cat)
            cat_feat   = one_hot_category(cat_id)
            feat       = np.concatenate([clip_feat, color_feat, cat_feat]).astype(np.float32)
            cache[item_id] = feat
            written += 1

        # Save checkpoint every 5000 images
        if written % 5000 < batch_size:
            torch.save(cache, FEATURE_CACHE_PATH)

        elapsed = time.time() - t0
        done    = start + len(batch_paths)
        eta     = elapsed / done * (total - done) if done > 0 else 0
        print(
            f"\r  {done:>6}/{total}  "
            f"GPU {torch.cuda.memory_allocated() // 1024**2}MB  "
            f"ETA {eta/60:.1f}min      ",
            end="", flush=True,
        )

    torch.save(cache, FEATURE_CACHE_PATH)
    print(f"\n\nDone. {written:,} features saved to {FEATURE_CACHE_PATH}")
    print(f"Total time: {(time.time()-t0)/60:.1f} min")
    print("\nNow run:")
    print("  python ml\\train_polyvore.py --reset --hidden-dim 512 --amp --epochs 50")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--batch-size", type=int, default=128)
    args = parser.parse_args()
    build_cache(args.batch_size)
