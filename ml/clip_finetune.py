"""
Fine-tune CLIP's visual encoder on Polyvore Outfits using supervised contrastive learning.

Positive pairs  : two items from the same *compatible* outfit (label = 1).
Negative pairs  : two items sampled from different outfits (random hard negatives).

Only the last --blocks transformer blocks of the visual encoder, its final
LayerNorm, and the projection matrix are trained.  Everything else stays frozen.
This keeps the number of trainable parameters small enough to fit in a typical
VRAM budget (~400 MB for 2 blocks of ViT-B/32 with batch_size=64).

After fine-tuning:
1. The model is saved to ml/clip_finetuned.pt.
2. Set CLIP_MODEL_PATH=ml/clip_finetuned.pt and re-run train_polyvore.py --reset
   so that the GNN is trained on the updated features.

Usage
-----
    python ml/clip_finetune.py                   # defaults: 5 epochs, lr=1e-5, 2 blocks
    python ml/clip_finetune.py --blocks 4 --epochs 10 --lr 5e-6

Options
-------
--epochs        N   Training epochs          (default: 5)
--lr            F   Learning rate            (default: 1e-5)
--batch-size    N   Pairs per step           (default: 64)
--blocks        N   CLIP blocks to unfreeze  (default: 2)
--temp          F   Contrastive temperature  (default: 0.07)
--neg-ratio     F   Negatives per positive   (default: 1.0)
"""

import argparse
import random
import sys
from pathlib import Path
from typing import List, Tuple

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from torch.utils.data import DataLoader, Dataset

sys.path.insert(0, str(Path(__file__).parent))
from polyvore_dataset import (
    POLYVORE_ROOT,
    load_compatibility,
    load_outfits,
)

FINETUNED_CLIP_PATH = Path(__file__).parent / "clip_finetuned.pt"


# ── Dataset ────────────────────────────────────────────────────────────────────

class FashionPairsDataset(Dataset):
    """Image pairs for contrastive CLIP fine-tuning.

    Each sample is (img1_path, img2_path, label) where label=1 means the two
    items belong to the same compatible outfit and label=0 means they don't.
    """

    def __init__(self, split: str = "train", neg_ratio: float = 1.0, max_pairs: int = 0):
        images_dir = POLYVORE_ROOT / "images"

        outfits = load_outfits(split)
        compat  = load_compatibility(split)

        outfit_index = {
            o["set_id"]: {str(it["index"]): str(it["item_id"]) for it in o["items"]}
            for o in outfits
        }

        pairs: List[Tuple[str, str, int]] = []
        all_ids: List[str] = []

        for label, set_id, item_indices in compat:
            if label != 1:
                continue
            outfit = outfit_index.get(set_id, {})
            ids = [
                outfit[i] for i in item_indices
                if i in outfit and (images_dir / f"{outfit[i]}.jpg").exists()
            ]
            if len(ids) < 2:
                continue
            for a in range(len(ids)):
                for b in range(a + 1, len(ids)):
                    pairs.append((ids[a], ids[b], 1))
            all_ids.extend(ids)

        # Cap positives before building negatives so max_pairs is respected
        rng = random.Random(42)
        if max_pairs > 0 and len(pairs) > max_pairs // 2:
            pairs = rng.sample(pairs, max_pairs // 2)

        unique_ids = list(set(all_ids))
        n_neg = int(len(pairs) * neg_ratio)
        added = 0
        attempts = 0
        while added < n_neg and attempts < n_neg * 10:
            attempts += 1
            id1, id2 = rng.sample(unique_ids, 2)
            if (images_dir / f"{id1}.jpg").exists() and (images_dir / f"{id2}.jpg").exists():
                pairs.append((id1, id2, 0))
                added += 1

        rng.shuffle(pairs)
        self.pairs = [(images_dir / f"{a}.jpg", images_dir / f"{b}.jpg", lbl)
                      for a, b, lbl in pairs]

    def __len__(self) -> int:
        return len(self.pairs)

    def __getitem__(self, idx: int):
        p1, p2, label = self.pairs[idx]
        img1 = Image.open(p1).convert("RGB")
        img2 = Image.open(p2).convert("RGB")
        return img1, img2, label


# ── CLIP helpers ───────────────────────────────────────────────────────────────

def unfreeze_clip_blocks(clip_model, n_blocks: int) -> None:
    """Freeze all CLIP parameters, then unfreeze the last n_blocks + ln_post + proj."""
    for param in clip_model.parameters():
        param.requires_grad_(False)

    visual    = clip_model.visual
    resblocks = visual.transformer.resblocks
    total     = len(resblocks)

    for blk in resblocks[total - n_blocks:]:
        for param in blk.parameters():
            param.requires_grad_(True)

    for attr in ("ln_post",):
        layer = getattr(visual, attr, None)
        if layer is not None:
            for param in layer.parameters():
                param.requires_grad_(True)

    if hasattr(visual, "proj") and visual.proj is not None:
        visual.proj.requires_grad_(True)

    # CLIP loads weights as fp16 — cast trainable params to fp32 so the
    # AMP GradScaler can unscale gradients without crashing.
    for param in clip_model.parameters():
        if param.requires_grad:
            param.data = param.data.float()

    trainable = sum(p.numel() for p in clip_model.parameters() if p.requires_grad)
    total_p   = sum(p.numel() for p in clip_model.parameters())
    print(f"[CLIP] {trainable:,} / {total_p:,} params trainable "
          f"(last {n_blocks} blocks + ln_post + proj)")


def contrastive_loss(
    emb1: torch.Tensor,
    emb2: torch.Tensor,
    labels: torch.Tensor,
    temp: float = 0.07,
) -> torch.Tensor:
    """Supervised pairwise contrastive loss (binary).

    Positive pairs (label=1): maximise cosine similarity.
    Negative pairs (label=0): minimise it.
    Temperature controls sharpness — lower temp → harder decision boundary.
    """
    e1 = F.normalize(emb1, dim=-1)
    e2 = F.normalize(emb2, dim=-1)
    sim = (e1 * e2).sum(dim=-1) / temp          # [B]
    loss_pos = -F.logsigmoid(sim)  * labels
    loss_neg = -F.logsigmoid(-sim) * (1 - labels)
    return (loss_pos + loss_neg).mean()


# ── Collate (module-level so Windows multiprocessing can pickle it) ────────────

class CollateFn:
    """Applies CLIP preprocessing to image pairs and stacks into tensors.

    Defined at module level (not inside finetune()) so it can be pickled
    by Windows spawn-based multiprocessing workers.
    """
    def __init__(self, preprocess):
        self.preprocess = preprocess

    def __call__(self, batch):
        imgs1, imgs2, labels = zip(*batch)
        t1  = torch.stack([self.preprocess(i) for i in imgs1])
        t2  = torch.stack([self.preprocess(i) for i in imgs2])
        lbl = torch.tensor(labels, dtype=torch.float32)
        return t1, t2, lbl


# ── Training ───────────────────────────────────────────────────────────────────

def finetune(args: argparse.Namespace) -> None:
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Device : {device}")

    if not POLYVORE_ROOT.exists():
        print(f"[ERROR] Polyvore dataset not found at {POLYVORE_ROOT}")
        print("  Download from https://github.com/mvasil/fashion-compatibility")
        sys.exit(1)

    import clip
    clip_model, preprocess = clip.load("ViT-B/32", device=device)
    unfreeze_clip_blocks(clip_model, args.blocks)

    print("\nBuilding pair dataset …")
    ds = FashionPairsDataset(split="train", neg_ratio=args.neg_ratio, max_pairs=args.max_pairs)
    loader = DataLoader(
        ds, batch_size=args.batch_size, shuffle=True,
        collate_fn=CollateFn(preprocess), num_workers=2,
        persistent_workers=True,
    )
    n_pos = sum(1 for _, _, lbl in ds.pairs if lbl == 1)
    n_neg = len(ds) - n_pos
    print(f"  {len(ds):,} pairs  ({n_pos:,} pos / {n_neg:,} neg)")

    trainable_params = [p for p in clip_model.parameters() if p.requires_grad]
    optimiser = torch.optim.AdamW(trainable_params, lr=args.lr, weight_decay=0.01)
    use_amp   = device == "cuda"
    scaler    = torch.amp.GradScaler("cuda", enabled=use_amp)

    print(f"\nTraining for {args.epochs} epoch(s)  lr={args.lr}  "
          f"batch={args.batch_size}  temp={args.temp}")
    print("─" * 60)

    best_loss = float("inf")

    for epoch in range(1, args.epochs + 1):
        clip_model.train()
        total_loss, n = 0.0, 0

        for t1, t2, labels in loader:
            t1, t2, labels = t1.to(device), t2.to(device), labels.to(device)
            optimiser.zero_grad()
            with torch.amp.autocast("cuda", enabled=use_amp):
                emb1 = clip_model.encode_image(t1).float()
                emb2 = clip_model.encode_image(t2).float()
                loss = contrastive_loss(emb1, emb2, labels, temp=args.temp)

            scaler.scale(loss).backward()
            scaler.unscale_(optimiser)
            torch.nn.utils.clip_grad_norm_(trainable_params, max_norm=1.0)
            scaler.step(optimiser)
            scaler.update()

            total_loss += loss.item() * len(labels)
            n          += len(labels)

        avg = total_loss / max(n, 1)
        print(f"Epoch {epoch:>2}/{args.epochs}  loss={avg:.4f}")

        if avg < best_loss:
            best_loss = avg
            torch.save(clip_model.state_dict(), FINETUNED_CLIP_PATH)
            print(f"  → Saved to {FINETUNED_CLIP_PATH}")

    print(f"\nDone. Best loss: {best_loss:.4f}")
    print(f"Fine-tuned CLIP saved to: {FINETUNED_CLIP_PATH}")
    print("\nNext: delete the old CLIP feature cache and retrain the GNN:")
    print(f"  del ml\\polyvore_outfits\\clip_feature_cache.pt")
    print(f"  set CLIP_MODEL_PATH=ml\\clip_finetuned.pt")
    print(f"  python ml\\train_polyvore.py --reset")


# ── Entry point ────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Fine-tune CLIP on Polyvore fashion pairs")
    parser.add_argument("--epochs",    type=int,   default=5)
    parser.add_argument("--lr",        type=float, default=1e-5)
    parser.add_argument("--batch-size",type=int,   default=64)
    parser.add_argument("--blocks",    type=int,   default=2,
                        help="CLIP visual transformer blocks to unfreeze (default: 2)")
    parser.add_argument("--temp",      type=float, default=0.07,
                        help="Contrastive temperature (default: 0.07)")
    parser.add_argument("--neg-ratio", type=float, default=1.0,
                        help="Negative pairs per positive (default: 1.0)")
    parser.add_argument("--max-pairs", type=int,   default=100000,
                        help="Max total pairs to train on per epoch (default: 100000)")
    finetune(parser.parse_args())
