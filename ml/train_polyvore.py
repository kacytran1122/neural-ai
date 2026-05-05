"""
Train / evaluate ItemCompatibilityGNN on the Polyvore Outfits dataset.

Usage
-----
# Train from scratch (or continue from existing weights):
    python ml/train_polyvore.py

# Evaluate only (no training):
    python ml/train_polyvore.py --eval-only

# Force fresh training, ignoring any saved weights:
    python ml/train_polyvore.py --reset

Options
-------
--epochs     N      Number of training epochs        (default: 20)
--lr         F      Learning rate                    (default: 0.001)
--batch-size N      Outfits per gradient step        (default: 32)
--eval-only         Skip training, run test-set AUC only
--reset             Ignore existing weights, train from scratch

Output
------
Best checkpoint is saved to item_compatibility_gnn.pth (project root) and
is automatically picked up by analyze_outfit.py at inference time.

AUC is computed via the Mann-Whitney U statistic — the standard metric for
the Polyvore compatibility task.

Prerequisites
-------------
    pip install openai-clip torch torchvision pillow numpy

Dataset
-------
Place the Polyvore Outfits dataset at ml/polyvore_outfits/ or set the
POLYVORE_ROOT environment variable.  See polyvore_dataset.py for the
expected directory layout.
"""

import argparse
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from torch.utils.data import DataLoader

# Allow running from both ml/ and the project root.
sys.path.insert(0, str(Path(__file__).parent))
from polyvore_dataset import (
    MODEL_PATH,
    POLYVORE_ROOT,
    ItemCompatibilityGNN,
    PolyvoreCompatibilityDataset,
    collate_skip_none,
)


# ── AUC evaluation ─────────────────────────────────────────────────────────────

def evaluate(model: nn.Module, dataset: PolyvoreCompatibilityDataset, device: str) -> dict:
    model.eval()
    loader = DataLoader(
        dataset, batch_size=1, shuffle=False,
        collate_fn=collate_skip_none, num_workers=0,
    )
    scores, labels = [], []
    with torch.no_grad():
        for batch in loader:
            for x, adj, y in batch:
                pred = model(x.to(device), adj.to(device)).item()
                scores.append(pred)
                labels.append(y.item())

    scores = np.array(scores, dtype=np.float64)
    labels = np.array(labels, dtype=np.int32)
    pos = scores[labels == 1]
    neg = scores[labels == 0]
    if len(pos) == 0 or len(neg) == 0:
        return {"auc": 0.5, "n_pos": int(len(pos)), "n_neg": int(len(neg))}

    # Mann-Whitney U  (O(n²) but fine for Polyvore-scale test sets)
    concordant = int(sum(p > n for p in pos for n in neg))
    auc = concordant / (len(pos) * len(neg))
    return {"auc": float(auc), "n_pos": int(len(pos)), "n_neg": int(len(neg))}


# ── Training loop ──────────────────────────────────────────────────────────────

def train(args: argparse.Namespace) -> None:
    # ── Validate dataset root ──────────────────────────────────────────────────
    if not POLYVORE_ROOT.exists():
        print(f"[ERROR] Polyvore dataset not found at {POLYVORE_ROOT}")
        print("  Set the POLYVORE_ROOT environment variable or place the dataset at ml/polyvore_outfits/")
        print("  See polyvore_dataset.py for the expected directory layout.")
        sys.exit(1)

    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Device : {device}")
    print(f"Dataset: {POLYVORE_ROOT}")

    # ── Datasets ───────────────────────────────────────────────────────────────
    print("\nLoading datasets …")
    train_ds = PolyvoreCompatibilityDataset(split="train")
    valid_ds = PolyvoreCompatibilityDataset(split="valid")
    test_ds  = PolyvoreCompatibilityDataset(split="test")
    print(f"  train={len(train_ds):,}  valid={len(valid_ds):,}  test={len(test_ds):,}")

    # ── Model ──────────────────────────────────────────────────────────────────
    model = ItemCompatibilityGNN().to(device)
    if MODEL_PATH.exists() and not args.reset:
        model.load_state_dict(torch.load(MODEL_PATH, map_location=device))
        print(f"Loaded existing weights from {MODEL_PATH}")
    else:
        print("Starting from random weights.")

    if args.eval_only:
        print("\n── Test-set evaluation ──────────────────────────────────────────")
        metrics = evaluate(model, test_ds, device)
        print(f"AUC  : {metrics['auc']:.4f}")
        print(f"Pairs: {metrics['n_pos']:,} pos / {metrics['n_neg']:,} neg")
        return

    # ── Optimiser / scheduler ──────────────────────────────────────────────────
    optimiser  = torch.optim.Adam(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler  = torch.optim.lr_scheduler.StepLR(optimiser, step_size=5, gamma=0.5)
    criterion  = nn.BCELoss()
    best_auc   = 0.0

    print(f"\nTraining for {args.epochs} epoch(s), lr={args.lr}, batch={args.batch_size}")
    print("─" * 60)

    for epoch in range(1, args.epochs + 1):
        model.train()
        loader = DataLoader(
            train_ds,
            batch_size=args.batch_size,
            shuffle=True,
            collate_fn=collate_skip_none,
            num_workers=0,
        )

        total_loss, n_samples = 0.0, 0
        t0 = time.time()

        for batch in loader:
            for x, adj, y in batch:
                x, adj, y = x.to(device), adj.to(device), y.to(device)
                pred = model(x, adj)
                loss = criterion(pred, y)
                optimiser.zero_grad()
                loss.backward()
                nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
                optimiser.step()
                total_loss += loss.item()
                n_samples  += 1

        scheduler.step()
        avg_loss = total_loss / max(n_samples, 1)
        elapsed  = time.time() - t0

        val = evaluate(model, valid_ds, device)
        print(
            f"Epoch {epoch:>3}/{args.epochs}  "
            f"loss={avg_loss:.4f}  val_auc={val['auc']:.4f}  "
            f"({elapsed:.0f}s)"
        )

        if val["auc"] > best_auc:
            best_auc = val["auc"]
            torch.save(model.state_dict(), MODEL_PATH)
            print(f"  → New best (AUC={best_auc:.4f}) saved to {MODEL_PATH}")

    # ── Final test-set evaluation ──────────────────────────────────────────────
    print("\n── Test-set evaluation ──────────────────────────────────────────────")
    model.load_state_dict(torch.load(MODEL_PATH, map_location=device))
    test = evaluate(model, test_ds, device)
    print(f"AUC  : {test['auc']:.4f}")
    print(f"Pairs: {test['n_pos']:,} pos / {test['n_neg']:,} neg")


# ── Entry point ────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train GNN on Polyvore Outfits")
    parser.add_argument("--epochs",     type=int,   default=20)
    parser.add_argument("--lr",         type=float, default=0.001)
    parser.add_argument("--batch-size", type=int,   default=32)
    parser.add_argument("--eval-only",  action="store_true",
                        help="Skip training; run test-set AUC only")
    parser.add_argument("--reset",      action="store_true",
                        help="Ignore existing weights and train from scratch")
    train(parser.parse_args())
