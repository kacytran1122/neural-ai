"""
Zero-shot clothing-type classifier using OpenAI CLIP.

Classifies cropped clothing regions into human-readable garment names
(e.g. "polo shirt", "jeans") using cosine similarity between the image
embedding and a set of text label embeddings.  Text embeddings are cached
after the first call so subsequent frames are cheap.

Falls back gracefully to (None, 0.0) when CLIP is not installed or the
model fails to load — callers should always check for a None return.
"""

import torch
from PIL import Image

_CLIP_MODEL      = None
_CLIP_PREPROCESS = None
_CLIP_TEXT_CACHE: dict = {}   # tuple(labels) → text feature tensor
_CLIP_LOAD_FAILED = False

# ── Label sets per region type ────────────────────────────────────────────────

TORSO_LABELS = [
    "t-shirt",
    "polo shirt",
    "dress shirt",
    "hoodie",
    "sweatshirt",
    "sweater",
    "blazer",
    "jacket",
    "tank top",
    "cardigan",
]

BOTTOM_LABELS = [
    "jeans",
    "chinos",
    "dress trousers",
    "shorts",
    "joggers",
    "skirt",
    "leggings",
]

_REGION_LABELS: dict = {
    "top":       TORSO_LABELS,
    "torso":     TORSO_LABELS,
    "bottom":    BOTTOM_LABELS,
    "left_leg":  BOTTOM_LABELS,
    "right_leg": BOTTOM_LABELS,
    # arms are not classified — sleeve alone is too ambiguous
}


# ── Model loading ─────────────────────────────────────────────────────────────

def load_clip_model():
    global _CLIP_MODEL, _CLIP_PREPROCESS, _CLIP_LOAD_FAILED
    if _CLIP_MODEL is not None:
        return _CLIP_MODEL, _CLIP_PREPROCESS
    if _CLIP_LOAD_FAILED:
        return None, None
    try:
        import clip
        _CLIP_MODEL, _CLIP_PREPROCESS = clip.load("ViT-B/32", device="cpu")
        _CLIP_MODEL.eval()
        return _CLIP_MODEL, _CLIP_PREPROCESS
    except Exception as e:
        print(f"[clip] load_clip_model failed: {e}", flush=True)
        _CLIP_LOAD_FAILED = True
        return None, None


# ── Internal helpers ──────────────────────────────────────────────────────────

def _get_text_features(labels: tuple, model):
    """Compute and cache unit-norm text embeddings for a label tuple."""
    if labels in _CLIP_TEXT_CACHE:
        return _CLIP_TEXT_CACHE[labels]
    try:
        import clip
        tokens = clip.tokenize([f"a photo of a {l}" for l in labels])
        with torch.no_grad():
            feats = model.encode_text(tokens)
            feats = feats / feats.norm(dim=-1, keepdim=True)
        _CLIP_TEXT_CACHE[labels] = feats
        return feats
    except Exception as e:
        print(f"[clip] text encoding failed: {e}", flush=True)
        return None


# ── Public API ────────────────────────────────────────────────────────────────

def classify_region(crop: Image.Image, region_type: str):
    """
    Return (clothing_type_str, confidence_float) for a PIL crop.
    Returns (None, 0.0) when the region type has no label set or CLIP is
    unavailable.  Confidence threshold checking is left to the caller.
    """
    label_list = _REGION_LABELS.get(region_type)
    if not label_list:
        return None, 0.0

    model, preprocess = load_clip_model()
    if model is None:
        return None, 0.0

    try:
        labels = tuple(label_list)
        text_feats = _get_text_features(labels, model)
        if text_feats is None:
            return None, 0.0

        img_tensor = preprocess(crop).unsqueeze(0)
        with torch.no_grad():
            img_feats = model.encode_image(img_tensor)
            img_feats = img_feats / img_feats.norm(dim=-1, keepdim=True)
            sims = (img_feats @ text_feats.T).softmax(dim=-1)

        best = int(sims[0].argmax())
        return label_list[best], float(sims[0][best])
    except Exception as e:
        print(f"[clip] classify_region failed: {e}", flush=True)
        return None, 0.0
