"""
ml/train_clothing_yolo.py
Fine-tune a YOLOv8 clothing-detection model on Open Images V7.

Downloads the relevant clothing classes automatically via fiftyone (no
account or API key required — uses AWS public buckets).

Usage:
    python train_clothing_yolo.py                          # default settings
    python train_clothing_yolo.py --model yolov8s.pt --epochs 150 --samples 5000
    python train_clothing_yolo.py --skip-download --data-dir datasets/clothing

After training, copy the best weights and activate them:
    copy runs\\clothing_yolo\\weights\\best.pt ml\\clothing_yolo.pt
    set YOLO_CLOTHING_MODEL=clothing_yolo.pt   (Windows)
    export YOLO_CLOTHING_MODEL=clothing_yolo.pt  (Linux/macOS)

Requirements (one-time):
    pip install fiftyone ultralytics torch pyyaml pillow
"""

import argparse
import os
import shutil
import sys
import yaml
from pathlib import Path


# ── Class mapping ─────────────────────────────────────────────────────────────
# Maps Open Images V7 label strings → our 5 unified clothing categories.
LABEL_MAP = {
    # top
    "Clothing": "top", "Top": "top", "Shirt": "top",
    "Blouse": "top", "Polo shirt": "top", "Swimwear": "top",
    "Brassiere": "top", "Suit": "top",
    # bottom
    "Shorts": "bottom", "Trousers": "bottom",
    "Skirt": "bottom", "Jeans": "bottom", "Miniskirt": "bottom",
    # dress / jumpsuit
    "Dress": "dress", "Swimsuit": "dress",
    # outerwear
    "Coat": "outerwear", "Jacket": "outerwear",
    "Raincoat": "outerwear",
    # shoes
    "Boot": "shoes", "High heels": "shoes", "Sneakers": "shoes",
    "Sandal": "shoes", "Shoe": "shoes", "Footwear": "shoes",
}

CLASSES     = ["top", "bottom", "dress", "outerwear", "shoes"]
CLASS_INDEX = {cls: i for i, cls in enumerate(CLASSES)}
OI_LABELS   = list(LABEL_MAP.keys())   # Open Images classes to request


# ── Data download & export ────────────────────────────────────────────────────

def _ensure_fiftyone():
    try:
        import fiftyone          # noqa: F401
    except ImportError:
        print("fiftyone not found — installing...")
        os.system(f'"{sys.executable}" -m pip install fiftyone -q')


def download_open_images(data_dir: Path, max_train: int, max_val: int):
    _ensure_fiftyone()
    import fiftyone as fo
    import fiftyone.zoo as foz

    splits = {"train": max_train, "validation": max_val}
    datasets = {}
    for split, n in splits.items():
        name = f"fitza_clothing_{split}"
        if fo.dataset_exists(name):
            print(f"  [{split}] using cached dataset '{name}'")
            datasets[split] = fo.load_dataset(name)
        else:
            print(f"  [{split}] downloading {n} samples from Open Images V7…")
            ds = foz.load_zoo_dataset(
                "open-images-v7",
                split=split,
                label_types=["detections"],
                classes=OI_LABELS,
                max_samples=n,
                dataset_name=name,
            )
            ds.persistent = True
            datasets[split] = ds
    return datasets


def export_yolo(datasets: dict, data_dir: Path):
    from PIL import Image as PILImage

    for split, ds in datasets.items():
        imgs_dir   = data_dir / split / "images"
        labels_dir = data_dir / split / "labels"
        imgs_dir.mkdir(parents=True, exist_ok=True)
        labels_dir.mkdir(parents=True, exist_ok=True)

        print(f"  [{split}] exporting {len(ds)} samples…")
        for sample in ds:
            if sample.ground_truth is None:
                continue
            src = Path(sample.filepath)
            if not src.exists():
                continue

            if sample.metadata and sample.metadata.width:
                w, h = sample.metadata.width, sample.metadata.height
            else:
                with PILImage.open(src) as img:
                    w, h = img.size

            lines = []
            for det in sample.ground_truth.detections:
                cls = LABEL_MAP.get(det.label)
                if cls is None:
                    continue
                # fiftyone bbox: [x_top_left, y_top_left, width, height] normalised
                bx, by, bw, bh = det.bounding_box
                cx = bx + bw / 2
                cy = by + bh / 2
                lines.append(f"{CLASS_INDEX[cls]} {cx:.6f} {cy:.6f} {bw:.6f} {bh:.6f}")

            if not lines:
                continue

            dst = imgs_dir / src.name
            if not dst.exists():
                shutil.copy2(src, dst)
            (labels_dir / (src.stem + ".txt")).write_text("\n".join(lines))


def write_dataset_yaml(data_dir: Path) -> Path:
    cfg = {
        "path":  str(data_dir.resolve()),
        "train": "train/images",
        "val":   "validation/images",
        "nc":    len(CLASSES),
        "names": CLASSES,
    }
    out = data_dir / "clothing.yaml"
    out.write_text(yaml.dump(cfg, default_flow_style=False))
    print(f"  Dataset config: {out}")
    return out


# ── Training ──────────────────────────────────────────────────────────────────

def _has_gpu() -> bool:
    try:
        import torch
        return torch.cuda.is_available()
    except Exception:
        return False


def train(yaml_path: Path, base_model: str, epochs: int, output_dir: Path) -> Path:
    from ultralytics import YOLO

    device = "0" if _has_gpu() else "cpu"
    print(f"  Device: {'GPU' if device == '0' else 'CPU (slow — GPU recommended)'}")

    model = YOLO(base_model)
    results = model.train(
        data=str(yaml_path),
        epochs=epochs,
        imgsz=640,
        batch=16 if device == "0" else 8,
        workers=4,
        project=str(output_dir.parent),
        name=output_dir.name,
        exist_ok=True,
        patience=25,        # early stopping: stop if no improvement for 25 epochs
        save=True,
        device=device,
        # ── Augmentation settings tuned for outfit / street photography ──
        hsv_h=0.015,        # slight hue jitter
        hsv_s=0.70,         # saturation jitter (clothing colours vary widely)
        hsv_v=0.40,         # brightness jitter (indoor vs outdoor light)
        degrees=6.0,        # small rotation (people rarely tilt >6°)
        translate=0.10,     # crop offset
        scale=0.50,         # scale jitter (model must work at all distances)
        shear=2.0,
        perspective=0.0003,
        flipud=0.00,        # people do not appear upside-down
        fliplr=0.50,        # mirror is always valid for outfits
        mosaic=1.00,        # mosaic augmentation
        mixup=0.10,
        copy_paste=0.10,
    )

    best = Path(results.save_dir) / "weights" / "best.pt"
    print(f"\n  Best weights: {best}")
    return best


# ── CLI ───────────────────────────────────────────────────────────────────────

def main():
    ap = argparse.ArgumentParser(
        description="Train a YOLOv8 clothing-detection model on Open Images V7"
    )
    ap.add_argument("--model",         default="yolov8s.pt",
                    help="Base YOLO checkpoint (yolov8n/s/m/l/x.pt)")
    ap.add_argument("--epochs",        type=int, default=100)
    ap.add_argument("--samples",       type=int, default=3000,
                    help="Max training images to download per class group")
    ap.add_argument("--data-dir",      default="datasets/clothing")
    ap.add_argument("--output",        default="runs/clothing_yolo")
    ap.add_argument("--skip-download", action="store_true",
                    help="Use existing data-dir (skip fiftyone download)")
    args = ap.parse_args()

    data_dir   = Path(args.data_dir)
    output_dir = Path(args.output)
    data_dir.mkdir(parents=True, exist_ok=True)

    print("=" * 60)
    print("  Fitza — YOLOv8 Clothing Detector Training")
    print("=" * 60)
    print(f"  Base model : {args.model}")
    print(f"  Epochs     : {args.epochs}")
    print(f"  Samples    : {args.samples} train / {args.samples // 5} val")
    print(f"  Dataset dir: {data_dir}")
    print(f"  Output dir : {output_dir}")
    print()

    yaml_path = data_dir / "clothing.yaml"

    if not args.skip_download:
        print("── Downloading Open Images V7 clothing data ──")
        datasets = download_open_images(data_dir, args.samples, args.samples // 5)
        print("── Exporting to YOLO format ──")
        export_yolo(datasets, data_dir)
        yaml_path = write_dataset_yaml(data_dir)
    else:
        if not yaml_path.exists():
            print(f"ERROR: {yaml_path} not found. Run without --skip-download first.")
            sys.exit(1)
        print(f"  Using existing dataset at {data_dir}")

    print()
    print("── Training ──")
    best = train(yaml_path, args.model, args.epochs, output_dir)

    print()
    print("── Done ──")
    print(f"  To activate the trained model, copy it and set the env var:")
    print(f"    copy {best}  ml\\clothing_yolo.pt")
    print(f"    set YOLO_CLOTHING_MODEL=clothing_yolo.pt")


if __name__ == "__main__":
    main()
