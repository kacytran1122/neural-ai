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
--epochs     N      Number of training epochs        (default: 50)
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
import torch.nn.functional as F
from torch.utils.data import DataLoader, Dataset

# Allow running from both ml/ and the project root.
sys.path.insert(0, str(Path(__file__).parent))
from polyvore_dataset import (
    MODEL_PATH,
    POLYVORE_ROOT,
    ItemCompatibilityGNN,
    PolyvoreCompatibilityDataset,
    collate_skip_none,
    build_adj,
    load_feature_cache,
    save_feature_cache,
)


def smooth_bce(logit: torch.Tensor, label: torch.Tensor, smoothing: float = 0.1) -> torch.Tensor:
    """BCEWithLogitsLoss with label smoothing to prevent overconfident predictions."""
    soft = label * (1.0 - smoothing) + (1.0 - label) * smoothing
    return F.binary_cross_entropy_with_logits(logit, soft)


class SyntheticCompatibilityDataset(Dataset):
    """Random outfit data for pipeline validation when Polyvore is unavailable.

    Features are unit-normalised random vectors matching the 525-dim input the
    real model expects.  Labels alternate 0/1 for a balanced dataset.

    WARNING: a model trained on this data will not generalise — use only to
    confirm the training loop and inference path are working end-to-end.
    """
    def __init__(self, n: int, seed: int = 0):
        self.n = n
        self.rng = np.random.default_rng(seed)

    def __len__(self):
        return self.n

    def __getitem__(self, idx):
        n_items = int(self.rng.integers(2, 7))
        feats = self.rng.standard_normal((n_items, ItemCompatibilityGNN.INPUT_DIM)).astype(np.float32)
        norms = np.linalg.norm(feats[:, :512], axis=1, keepdims=True)
        feats[:, :512] /= norms + 1e-8
        x = torch.tensor(feats, dtype=torch.float32)
        adj = build_adj(n_items)
        y = torch.tensor(float(idx % 2), dtype=torch.float32)
        return x, adj, y


# ── AUC evaluation ─────────────────────────────────────────────────────────────

def evaluate(model: nn.Module, dataset: Dataset, device: str) -> dict:
    model.eval()
    loader = DataLoader(
        dataset, batch_size=1, shuffle=False,
        collate_fn=collate_skip_none, num_workers=0,
    )
    scores, labels = [], []
    with torch.no_grad():
        for batch in loader:
            for x, adj, y in batch:
                logit = model(x.to(device), adj.to(device))
                scores.append(torch.sigmoid(logit).item())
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
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Device : {device}")

    # ── Feature cache ──────────────────────────────────────────────────────────
    # Load any previously computed CLIP embeddings so they are not re-computed.
    load_feature_cache()

    # ── Datasets ───────────────────────────────────────────────────────────────
    if args.synthetic:
        n = args.synthetic
        print(f"\n[WARNING] Using synthetic random data ({n:,} train / {n//5:,} val / {n//5:,} test).")
        print("  This validates the pipeline only — model will not generalise.")
        print("  Download Polyvore from https://github.com/mvasil/fashion-compatibility for real training.\n")
        train_ds = SyntheticCompatibilityDataset(n=n, seed=0)
        valid_ds = SyntheticCompatibilityDataset(n=max(n // 5, 50), seed=1)
        test_ds  = SyntheticCompatibilityDataset(n=max(n // 5, 50), seed=2)
    else:
        # ── Validate dataset root ──────────────────────────────────────────────
        if not POLYVORE_ROOT.exists():
            print(f"[ERROR] Polyvore dataset not found at {POLYVORE_ROOT}")
            print("  Options:")
            print("    1. Download from https://github.com/mvasil/fashion-compatibility")
            print("       and place at ml/polyvore_outfits/ (or set POLYVORE_ROOT env var)")
            print("    2. Run with --synthetic 5000 to validate the pipeline without the dataset")
            sys.exit(1)
        print(f"Dataset: {POLYVORE_ROOT}")
        print("\nLoading datasets …")
        train_ds = PolyvoreCompatibilityDataset(split="train")
        valid_ds = PolyvoreCompatibilityDataset(split="valid")
        test_ds  = PolyvoreCompatibilityDataset(split="test")

    print(f"  train={len(train_ds):,}  valid={len(valid_ds):,}  test={len(test_ds):,}")

    # ── Model ──────────────────────────────────────────────────────────────────
    model = ItemCompatibilityGNN(hidden_dim=args.hidden_dim).to(device)
    if MODEL_PATH.exists() and not args.reset:
        model.load_state_dict(torch.load(MODEL_PATH, map_location=device, weights_only=True))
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
    optimiser = torch.optim.Adam(model.parameters(), lr=args.lr, weight_decay=1e-4)
    # AMP scaler — no-op on CPU (enabled=False), active on CUDA if --amp passed.
    use_amp = args.amp and device == "cuda"
    scaler = torch.amp.GradScaler("cuda", enabled=use_amp)
    warmup_epochs = min(3, max(1, args.epochs // 7))
    cosine_epochs = max(1, args.epochs - warmup_epochs)
    warmup_sched = torch.optim.lr_scheduler.LinearLR(
        optimiser, start_factor=0.1, end_factor=1.0, total_iters=warmup_epochs)
    cosine_sched = torch.optim.lr_scheduler.CosineAnnealingLR(
        optimiser, T_max=cosine_epochs, eta_min=1e-5)
    scheduler = torch.optim.lr_scheduler.SequentialLR(
        optimiser, schedulers=[warmup_sched, cosine_sched], milestones=[warmup_epochs])
    # smooth_bce adds label smoothing (0.1) on top of BCEWithLogitsLoss.
    # Smoothing pushes targets away from hard 0/1, improving generalisation.
    criterion = smooth_bce
    best_auc  = 0.0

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
            if not batch:
                continue
            optimiser.zero_grad()
            batch_loss = 0.0
            for x, adj, y in batch:
                x, adj, y = x.to(device), adj.to(device), y.to(device)
                with torch.amp.autocast("cuda", enabled=use_amp):
                    pred = model(x, adj)
                    loss = criterion(pred, y) / len(batch)
                scaler.scale(loss).backward()
                batch_loss += loss.item() * len(batch)
            scaler.unscale_(optimiser)
            nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
            scaler.step(optimiser)
            scaler.update()
            total_loss += batch_loss
            n_samples  += len(batch)

        scheduler.step()
        avg_loss = total_loss / max(n_samples, 1)
        elapsed  = time.time() - t0

        # After the first epoch all CLIP passes are done — flush to disk so
        # subsequent epochs (and future runs) read from cache instead.
        if epoch == 1 and not args.synthetic:
            save_feature_cache()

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

    # Persist any cache entries added during the final evaluation pass.
    if not args.synthetic:
        save_feature_cache()

    # ── Final test-set evaluation ──────────────────────────────────────────────
    print("\n── Test-set evaluation ──────────────────────────────────────────────")
    model.load_state_dict(torch.load(MODEL_PATH, map_location=device, weights_only=True))
    test = evaluate(model, test_ds, device)
    print(f"AUC  : {test['auc']:.4f}")
    print(f"Pairs: {test['n_pos']:,} pos / {test['n_neg']:,} neg")


# ── Entry point ────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train GNN on Polyvore Outfits")
    parser.add_argument("--epochs",     type=int,   default=50)
    parser.add_argument("--lr",         type=float, default=0.001)
    parser.add_argument("--batch-size", type=int,   default=32)
    parser.add_argument("--hidden-dim", type=int,   default=256,
                        help="GNN hidden dimension (default 256; try 512 for more capacity)")
    parser.add_argument("--amp",        action="store_true",
                        help="Enable automatic mixed precision (CUDA only, ~1.5-2× faster)")
    parser.add_argument("--eval-only",  action="store_true",
                        help="Skip training; run test-set AUC only")
    parser.add_argument("--reset",      action="store_true",
                        help="Ignore existing weights and train from scratch")
    parser.add_argument("--synthetic",  type=int,   default=0, metavar="N",
                        help="Train on N synthetic random outfits (pipeline validation only)")
    train(parser.parse_args())
