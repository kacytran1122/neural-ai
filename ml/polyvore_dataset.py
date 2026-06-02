"""
Polyvore Outfits dataset loader and GNN model shared between training and inference.

Expected dataset layout (set POLYVORE_ROOT env var or place at ml/polyvore_outfits/):

    polyvore_outfits/
    ├── images/                         # flat dir of <item_id>.jpg
    ├── polyvore_item_metadata.json
    └── nondisjoint/
        ├── train.json
        ├── valid.json
        ├── test.json
        ├── compatibility_train.txt
        ├── compatibility_valid.txt
        └── compatibility_test.txt

Download:
    Request the dataset from https://github.com/xthan/polyvore-dataset
    or the ECCV-2019 version at https://github.com/mvasil/fashion-compatibility
"""

import json
import os
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from torch.utils.data import Dataset

# ── Paths ──────────────────────────────────────────────────────────────────────

POLYVORE_ROOT = Path(os.getenv("POLYVORE_ROOT", Path(__file__).parent / "polyvore_outfits"))
MODEL_PATH = Path(__file__).parent.parent / "item_compatibility_gnn.pth"
# Set to the path of a fine-tuned CLIP model (saved by clip_finetune.py) to use
# custom visual features instead of the default ViT-B/32 weights.
CLIP_FINETUNED_PATH = os.getenv("CLIP_MODEL_PATH", "")

# ── Disk-backed CLIP feature cache ────────────────────────────────────────────
# CLIP is expensive (~0.1–1 s per image on CPU, ~0.01 s on GPU). Without
# caching, a 20-epoch run over Polyvore requires 1.4 M forward passes; with
# caching, it requires only ~70 k (the first epoch) and 0 thereafter.

FEATURE_CACHE_PATH = POLYVORE_ROOT / "clip_feature_cache.pt"
_FEATURE_CACHE: Dict[str, Optional[np.ndarray]] = {}
_CACHE_DIRTY = False   # track whether new entries were added


def load_feature_cache() -> None:
    """Load persisted features from disk into the module-level cache."""
    global _CACHE_DIRTY
    if _FEATURE_CACHE or not FEATURE_CACHE_PATH.exists():
        return
    try:
        data = torch.load(FEATURE_CACHE_PATH, weights_only=False, map_location="cpu")
        _FEATURE_CACHE.update(data)
        print(f"[cache] Loaded {len(_FEATURE_CACHE):,} CLIP features from {FEATURE_CACHE_PATH}")
    except Exception as exc:
        print(f"[cache] Could not load feature cache: {exc}")
    _CACHE_DIRTY = False


def save_feature_cache() -> None:
    """Flush newly computed features to disk."""
    global _CACHE_DIRTY
    if not _CACHE_DIRTY:
        return
    try:
        FEATURE_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        torch.save(dict(_FEATURE_CACHE), FEATURE_CACHE_PATH)
        print(f"[cache] Saved {len(_FEATURE_CACHE):,} CLIP features to {FEATURE_CACHE_PATH}")
        _CACHE_DIRTY = False
    except Exception as exc:
        print(f"[cache] Could not save feature cache: {exc}")

# ── Category taxonomy (matches itemcompatibility.py) ──────────────────────────

CATEGORY_TO_ID: Dict[str, int] = {
    "top": 0, "bottom": 1, "outerwear": 2,
    "dress": 3, "shoes": 4, "bag": 5, "accessory": 6,
}
ID_TO_CATEGORY = {v: k for k, v in CATEGORY_TO_ID.items()}
NUM_CATEGORIES = len(CATEGORY_TO_ID)


def category_name_to_id(name: str) -> int:
    name = name.lower()
    if any(k in name for k in ("shirt", "top", "blouse", "tee", "sweater", "hoodie", "tank", "camisole")):
        return CATEGORY_TO_ID["top"]
    if any(k in name for k in ("pant", "jean", "skirt", "short", "trouser", "legging", "bottom")):
        return CATEGORY_TO_ID["bottom"]
    if any(k in name for k in ("jacket", "coat", "blazer", "outer", "cardigan", "vest")):
        return CATEGORY_TO_ID["outerwear"]
    if any(k in name for k in ("dress", "romper", "jumpsuit", "gown")):
        return CATEGORY_TO_ID["dress"]
    if any(k in name for k in ("shoe", "boot", "sneaker", "heel", "sandal", "loafer", "flat")):
        return CATEGORY_TO_ID["shoes"]
    if any(k in name for k in ("bag", "purse", "clutch", "backpack", "tote", "satchel")):
        return CATEGORY_TO_ID["bag"]
    return CATEGORY_TO_ID["accessory"]


def one_hot_category(cat_id: int) -> np.ndarray:
    vec = np.zeros(NUM_CATEGORIES, dtype=np.float32)
    vec[min(cat_id, NUM_CATEGORIES - 1)] = 1.0
    return vec


# ── CLIP embedding ─────────────────────────────────────────────────────────────

_clip_model = None
_clip_preprocess = None


def load_clip():
    global _clip_model, _clip_preprocess
    if _clip_model is not None:
        return _clip_model, _clip_preprocess
    try:
        import clip  # openai-clip
        device = "cuda" if torch.cuda.is_available() else "cpu"
        _clip_model, _clip_preprocess = clip.load("ViT-B/32", device=device)
        if CLIP_FINETUNED_PATH and Path(CLIP_FINETUNED_PATH).exists():
            state = torch.load(CLIP_FINETUNED_PATH, map_location=device, weights_only=False)
            _clip_model.load_state_dict(state)
            print(f"[CLIP] Loaded fine-tuned weights from {CLIP_FINETUNED_PATH}")
        _clip_model.eval()
        return _clip_model, _clip_preprocess
    except ImportError:
        raise ImportError("openai-clip is required: pip install openai-clip")


@torch.no_grad()
def clip_embedding(image: Image.Image) -> np.ndarray:
    model, preprocess = load_clip()
    device = next(model.parameters()).device
    tensor = preprocess(image).unsqueeze(0).to(device)
    features = model.encode_image(tensor).squeeze(0).float().cpu().numpy()
    norm = np.linalg.norm(features)
    return features / (norm + 1e-8)


# ── Color features ─────────────────────────────────────────────────────────────

def _rgb_to_hsv(rgb: np.ndarray) -> np.ndarray:
    r, g, b = rgb / 255.0
    mx, mn = float(max(r, g, b)), float(min(r, g, b))
    diff = mx - mn
    if diff == 0:
        h = 0.0
    elif mx == r:
        h = (60.0 * ((g - b) / diff) + 360.0) % 360.0
    elif mx == g:
        h = 60.0 * ((b - r) / diff) + 120.0
    else:
        h = 60.0 * ((r - g) / diff) + 240.0
    s = 0.0 if mx == 0 else diff / mx
    return np.array([h / 360.0, s, mx], dtype=np.float32)


def color_features(image: Image.Image) -> np.ndarray:
    """6-dim HSV statistics: [mean_H, mean_S, mean_V, std_H, std_S, std_V]"""
    pixels = np.asarray(image.convert("RGB"), dtype=np.float32).reshape(-1, 3)
    stride = max(1, len(pixels) // 2000)
    pixels = pixels[::stride]
    hsv = np.array([_rgb_to_hsv(p) for p in pixels])
    return np.concatenate([hsv.mean(axis=0), hsv.std(axis=0)]).astype(np.float32)


# ── Node feature ───────────────────────────────────────────────────────────────

def item_node_features(image: Image.Image, category_name: str) -> np.ndarray:
    """525-dim vector: 512 (CLIP) + 6 (color HSV stats) + 7 (category one-hot)."""
    clip_feat = clip_embedding(image)        # (512,)
    color_feat = color_features(image)       # (6,)
    cat_id = category_name_to_id(category_name)
    cat_feat = one_hot_category(cat_id)      # (7,)
    return np.concatenate([clip_feat, color_feat, cat_feat]).astype(np.float32)


# ── GNN (matches analyze_outfit.py / itemcompatibility.py) ────────────────────

class _GCNLayer(nn.Module):
    def __init__(self, in_dim: int, out_dim: int):
        super().__init__()
        self.linear = nn.Linear(in_dim, out_dim)
        self.norm = nn.LayerNorm(out_dim)

    def forward(self, x: torch.Tensor, adj: torch.Tensor) -> torch.Tensor:
        return torch.relu(self.norm(self.linear(adj @ x)))


class ItemCompatibilityGNN(nn.Module):
    INPUT_DIM = 525
    HIDDEN_DIM = 256

    def __init__(self, hidden_dim: int = HIDDEN_DIM):
        super().__init__()
        self.hidden_dim = hidden_dim
        # Project the mixed-scale 525-dim feature vector into a clean embedding
        # space before any message passing, so GCN layers get normalised input.
        self.input_proj = nn.Sequential(
            nn.Linear(self.INPUT_DIM, hidden_dim),
            nn.LayerNorm(hidden_dim),
            nn.ReLU(),
        )
        self.gcn1 = _GCNLayer(hidden_dim, hidden_dim)
        self.gcn2 = _GCNLayer(hidden_dim, hidden_dim)
        self.gcn3 = _GCNLayer(hidden_dim, hidden_dim)
        self.dropout = nn.Dropout(0.1)
        # Learned query vector for scaled dot-product attention readout.
        # Outperforms a plain linear layer because attention scores are
        # normalised by sqrt(d), preventing saturation with larger hidden dims.
        self.attn_q = nn.Parameter(torch.randn(hidden_dim) * (hidden_dim ** -0.5))
        # No Sigmoid here — use BCEWithLogitsLoss during training for numerical
        # stability. Apply torch.sigmoid() explicitly at inference time.
        self.graph_head = nn.Sequential(
            nn.Linear(hidden_dim, hidden_dim // 2),
            nn.ReLU(),
            nn.Dropout(0.15),
            nn.Linear(hidden_dim // 2, 1),
        )

    def forward(self, x: torch.Tensor, adj: torch.Tensor) -> torch.Tensor:
        h = self.input_proj(x)
        h = self.dropout(self.gcn1(h, adj))
        h = self.dropout(self.gcn2(h, adj) + h)   # residual
        h = self.dropout(self.gcn3(h, adj) + h)   # residual
        # Scaled dot-product attention: scores = (h · q) / sqrt(d)
        scores = (h @ self.attn_q) / (self.hidden_dim ** 0.5)   # [N]
        attn_weights = torch.softmax(scores, dim=0).unsqueeze(1)  # [N, 1]
        graph_emb = (attn_weights * h).sum(dim=0)                  # [hidden_dim]
        return self.graph_head(graph_emb).squeeze(-1)              # raw logit


def build_adj(n: int) -> torch.Tensor:
    """Symmetrically normalised adjacency matrix with self-loops for n nodes."""
    A = torch.ones(n, n)
    degree = A.sum(dim=1)
    D_inv_sqrt = torch.diag(1.0 / torch.sqrt(degree))
    return D_inv_sqrt @ A @ D_inv_sqrt


# ── Polyvore data loaders ──────────────────────────────────────────────────────

def load_outfits(split: str = "train") -> List[Dict]:
    path = POLYVORE_ROOT / "nondisjoint" / f"{split}.json"
    with open(path) as f:
        return json.load(f)


def load_item_metadata() -> Dict[str, Dict]:
    path = POLYVORE_ROOT / "polyvore_item_metadata.json"
    with open(path) as f:
        return json.load(f)


def load_compatibility(split: str = "train") -> List[Tuple[int, str, List[str]]]:
    """Returns list of (label, set_id, [item_index_str, ...]) tuples.

    Actual file format per line:  <label> <set_id>_<idx1> <set_id>_<idx2> ...
    All item refs on a line share the same set_id prefix.
    label=1 → compatible outfit,  label=0 → incompatible.
    """
    path = POLYVORE_ROOT / "nondisjoint" / f"compatibility_{split}.txt"
    entries: List[Tuple[int, str, List[str]]] = []
    with open(path) as f:
        for line in f:
            parts = line.strip().split()
            if len(parts) < 3:
                continue
            label     = int(parts[0])
            item_refs = parts[1:]
            # Each ref is "{set_id}_{item_index}" — split on last underscore
            set_id      = item_refs[0].rsplit("_", 1)[0]
            item_indices = [ref.rsplit("_", 1)[1] for ref in item_refs]
            entries.append((label, set_id, item_indices))
    return entries


# ── PyTorch Dataset ────────────────────────────────────────────────────────────

class PolyvoreCompatibilityDataset(Dataset):
    """Binary compatibility classification over Polyvore Outfits.

    Each sample is a variable-length outfit (≥2 items).
    __getitem__ returns (node_features, adj_matrix, label) or None if the
    outfit cannot be loaded (filtered out by the collate function).
    """

    def __init__(self, split: str = "train", max_items: int = 8):
        self.images_dir = POLYVORE_ROOT / "images"
        self.metadata = load_item_metadata()
        self.max_items = max_items

        # set_id → {item_index_str → item_id}
        outfits = load_outfits(split)
        self.outfit_index: Dict[str, Dict[str, str]] = {
            outfit["set_id"]: {
                str(item["index"]): str(item["item_id"])
                for item in outfit["items"]
            }
            for outfit in outfits
        }

        self.entries = load_compatibility(split)

    def __len__(self) -> int:
        return len(self.entries)

    def _load_item(self, item_id: str) -> Optional[np.ndarray]:
        global _CACHE_DIRTY
        if item_id in _FEATURE_CACHE:
            return _FEATURE_CACHE[item_id]

        img_path = self.images_dir / f"{item_id}.jpg"
        if not img_path.exists():
            _FEATURE_CACHE[item_id] = None
            _CACHE_DIRTY = True
            return None
        meta = self.metadata.get(item_id, {})
        category = meta.get("semantic_category", "accessory")
        if not isinstance(category, str):
            category = ID_TO_CATEGORY.get(int(category) % NUM_CATEGORIES, "accessory")
        try:
            image = Image.open(img_path).convert("RGB")
            feat = item_node_features(image, category)
            _FEATURE_CACHE[item_id] = feat
            _CACHE_DIRTY = True
            return feat
        except Exception:
            _FEATURE_CACHE[item_id] = None
            _CACHE_DIRTY = True
            return None

    def __getitem__(self, idx: int):
        label, set_id, item_indices = self.entries[idx]
        outfit = self.outfit_index.get(set_id, {})

        node_features = []
        for idx_str in item_indices[: self.max_items]:
            item_id = outfit.get(idx_str)
            if item_id is None:
                continue
            feat = self._load_item(item_id)
            if feat is not None:
                node_features.append(feat)

        if len(node_features) < 2:
            return None

        x = torch.tensor(np.stack(node_features), dtype=torch.float32)
        adj = build_adj(len(node_features))
        y = torch.tensor(float(label), dtype=torch.float32)
        return x, adj, y


def collate_skip_none(batch):
    """DataLoader collate that drops None samples (items not found on disk)."""
    return [b for b in batch if b is not None]
