import json
import os
import sys
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from torchvision.models.detection import FasterRCNN_ResNet50_FPN_Weights, fasterrcnn_resnet50_fpn
from torchvision.transforms import functional as F

sys.path.insert(0, str(Path(__file__).parent))
try:
    from polyvore_dataset import ItemCompatibilityGNN, item_node_features, build_adj
    _GNN_AVAILABLE = True
except Exception:
    _GNN_AVAILABLE = False


PERSON_LABEL = 1
YOLO_PERSON_CLASS_ID = 0
MIN_PERSON_CONFIDENCE = 0.65
YOLO_MIN_PERSON_CONFIDENCE = float(os.getenv("YOLO_MIN_PERSON_CONFIDENCE", "0.25"))
YOLO_MODEL_NAME = os.getenv("YOLO_MODEL_NAME", "yolov8s.pt")
CATEGORY_TO_ID = {"top": 0, "bottom": 1, "outerwear": 2, "dress": 3, "shoes": 4, "bag": 5, "accessory": 6}
GNN_MODEL_PATH = Path(__file__).resolve().parents[1] / "item_compatibility_gnn.pth"
_YOLO_MODEL = None
_YOLO_LOAD_FAILED = False


def clamp(value, low, high):
    return max(low, min(high, value))


def load_model():
    weights = FasterRCNN_ResNet50_FPN_Weights.DEFAULT
    model = fasterrcnn_resnet50_fpn(weights=weights, box_score_thresh=MIN_PERSON_CONFIDENCE)
    model.eval()
    return model


def load_yolo_model():
    global _YOLO_MODEL, _YOLO_LOAD_FAILED
    if _YOLO_MODEL is not None:
        return _YOLO_MODEL
    if _YOLO_LOAD_FAILED:
        return None

    try:
        from ultralytics import YOLO

        _YOLO_MODEL = YOLO(YOLO_MODEL_NAME)
        return _YOLO_MODEL
    except Exception:
        _YOLO_LOAD_FAILED = True
        return None


def gnn_compatibility_score(crops, labels):
    """Score outfit compatibility using the trained GNN with real CLIP features.

    Falls back to None (heuristic path) if the model file is missing,
    polyvore_dataset is unavailable, or CLIP is not installed.
    """
    if not _GNN_AVAILABLE or not GNN_MODEL_PATH.exists() or len(crops) < 2:
        return None
    try:
        model = ItemCompatibilityGNN()
        model.load_state_dict(torch.load(GNN_MODEL_PATH, map_location="cpu", weights_only=True))
        model.eval()
        node_features = [item_node_features(crop, label) for crop, label in zip(crops, labels)]
        x = torch.tensor(np.stack(node_features), dtype=torch.float32)
        adj = build_adj(len(node_features))
        with torch.no_grad():
            return float(torch.sigmoid(model(x, adj)).item())
    except Exception:
        return None


@torch.no_grad()
def detect_people(image):
    yolo_model = load_yolo_model()
    if yolo_model is not None:
        try:
            results = yolo_model.predict(image, imgsz=640, conf=YOLO_MIN_PERSON_CONFIDENCE, verbose=False)
            people = []
            for result in results:
                boxes = getattr(result, "boxes", None)
                if boxes is None:
                    continue

                for box in boxes:
                    class_id = int(box.cls[0])
                    score = float(box.conf[0])
                    if class_id != YOLO_PERSON_CLASS_ID or score < YOLO_MIN_PERSON_CONFIDENCE:
                        continue

                    x1, y1, x2, y2 = [float(value) for value in box.xyxy[0].tolist()]
                    area = max(0.0, x2 - x1) * max(0.0, y2 - y1)
                    people.append((area, score, [x1, y1, x2, y2]))

            people.sort(reverse=True, key=lambda item: item[0])
            return [{"confidence": confidence, "box": box} for _, confidence, box in people]
        except Exception:
            pass

    model = load_model()
    tensor = F.to_tensor(image)
    prediction = model([tensor])[0]

    people = []
    for box, label, score in zip(prediction["boxes"], prediction["labels"], prediction["scores"]):
        if int(label.item()) != PERSON_LABEL or float(score.item()) < MIN_PERSON_CONFIDENCE:
            continue

        x1, y1, x2, y2 = [float(v) for v in box.tolist()]
        area = max(0, x2 - x1) * max(0, y2 - y1)
        people.append((area, score.item(), [x1, y1, x2, y2]))

    people.sort(reverse=True, key=lambda item: item[0])
    return [{"confidence": confidence, "box": box} for _, confidence, box in people]


def dominant_color(region):
    pixels = np.asarray(region.convert("RGB"), dtype=np.uint8).reshape(-1, 3)
    if len(pixels) == 0:
        return np.array([128, 128, 128], dtype=np.uint8)

    sample_stride = max(1, len(pixels) // 12000)
    pixels = pixels[::sample_stride]

    quantized = (pixels // 32).astype(np.int16)
    bins, counts = np.unique(quantized, axis=0, return_counts=True)
    winner = bins[int(np.argmax(counts))]
    mask = np.all(quantized == winner, axis=1)
    return pixels[mask].mean(axis=0).astype(np.uint8)


def rgb_to_hsv(rgb):
    r, g, b = [float(v) / 255.0 for v in rgb]
    mx = max(r, g, b)
    mn = min(r, g, b)
    diff = mx - mn

    if diff == 0:
        hue = 0
    elif mx == r:
        hue = (60 * ((g - b) / diff) + 360) % 360
    elif mx == g:
        hue = 60 * ((b - r) / diff) + 120
    else:
        hue = 60 * ((r - g) / diff) + 240

    saturation = 0 if mx == 0 else diff / mx
    value = mx
    return np.array([hue, saturation, value], dtype=np.float32)


def hue_distance(a, b):
    diff = abs(float(a) - float(b))
    return min(diff, 360 - diff)


def _rgb_to_lab(rgb):
    """Convert uint8 RGB → CIELab for perceptually-uniform colour distance."""
    r, g, b = [float(v) / 255.0 for v in rgb]
    def linearize(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = linearize(r), linearize(g), linearize(b)
    x = r * 0.4124 + g * 0.3576 + b * 0.1805
    y = r * 0.2126 + g * 0.7152 + b * 0.0722
    z = r * 0.0193 + g * 0.1192 + b * 0.9505
    x, y, z = x / 0.95047, y / 1.0, z / 1.08883
    def f(t):
        return t ** (1.0 / 3.0) if t > 0.008856 else 7.787 * t + 16.0 / 116.0
    fx, fy, fz = f(x), f(y), f(z)
    return np.array([116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)], dtype=np.float32)


def _is_neutral(hsv):
    _, s, v = hsv
    return s < 0.18 or v < 0.10


def _hue_harmony_score(d: float) -> float:
    if d < 30:   return 0.95   # analogous
    if d < 50:   return 0.82   # analogous-wide
    if d < 80:   return 0.55   # near-neutral (awkward)
    if d < 100:  return 0.72   # triadic / square
    if d < 130:  return 0.45   # discordant
    if d < 155:  return 0.78   # split-complementary
    return 0.90                # complementary


def harmony_score(colors):
    if len(colors) < 2:
        return 0.0
    hsv_list = [rgb_to_hsv(c) for c in colors]
    lab_list = [_rgb_to_lab(c) for c in colors]
    scores = []
    for i in range(len(hsv_list)):
        for j in range(i + 1, len(hsv_list)):
            if _is_neutral(hsv_list[i]) or _is_neutral(hsv_list[j]):
                scores.append(0.90)
                continue
            d_hue = hue_distance(hsv_list[i][0], hsv_list[j][0])
            hue_s = _hue_harmony_score(d_hue)
            lab_dist = float(np.linalg.norm(lab_list[i] - lab_list[j]))
            lab_h = 1.0 - min(1.0, lab_dist / 80.0)
            if d_hue >= 130:
                lab_h = max(lab_h, 0.55)
            sat_bal = 1.0 - min(1.0, abs(float(hsv_list[i][1]) - float(hsv_list[j][1])) * 1.4)
            val_bal = 1.0 - min(1.0, abs(float(hsv_list[i][2]) - float(hsv_list[j][2])) * 1.2)
            scores.append(hue_s * 0.60 + lab_h * 0.20 + sat_bal * 0.12 + val_bal * 0.08)
    return float(np.mean(scores)) if scores else 0.0


def compatibility_score(colors, labels, crops=None):
    hsv = [rgb_to_hsv(color) for color in colors]
    values = np.array([color[2] for color in hsv], dtype=np.float32)
    saturations = np.array([color[1] for color in hsv], dtype=np.float32)
    hues = np.array([color[0] for color in hsv], dtype=np.float32)

    contrast = clamp(float(values.max() - values.min()) * 1.25, 0.0, 1.0)
    saturation_control = 1.0 - clamp(float(saturations.std()) * 1.7, 0.0, 1.0)
    hue_spread = np.mean([hue_distance(a, b) for i, a in enumerate(hues) for b in hues[i + 1 :]])
    palette_intent = 0.9 if hue_spread < 55 or 145 <= hue_spread <= 205 else 0.68

    heuristic = float((contrast * 0.3) + (saturation_control * 0.32) + (palette_intent * 0.38))
    gnn_score = gnn_compatibility_score(crops, labels) if crops else None
    if gnn_score is None:
        return heuristic
    return float((gnn_score * 0.45) + (heuristic * 0.55))


def item_regions(person_crop, person_box):
    width, height = person_crop.size
    x1, y1, x2, y2 = person_box
    absolute_x = int(x1)
    absolute_y = int(y1)

    regions = [
        ("top", (0.18, 0.18, 0.82, 0.46), "#38bdf8"),
        ("bottom", (0.2, 0.45, 0.8, 0.76), "#f97316"),
        ("shoes", (0.18, 0.76, 0.82, 0.96), "#a3e635"),
    ]

    detections = []
    colors = []
    crops = []
    for label, bounds, color in regions:
        left = int(width * bounds[0])
        top = int(height * bounds[1])
        right = int(width * bounds[2])
        bottom = int(height * bounds[3])
        crop = person_crop.crop((left, top, right, bottom))
        crops.append(crop)
        dominant = dominant_color(crop)
        colors.append(dominant)
        r, g, b = int(dominant[0]), int(dominant[1]), int(dominant[2])
        detections.append(
            {
                "label": label,
                "confidence": 0.74,
                "x": absolute_x + left,
                "y": absolute_y + top,
                "w": right - left,
                "h": bottom - top,
                "color": color,
                "clothingColor": f"#{r:02x}{g:02x}{b:02x}",
            }
        )

    return detections, colors, crops


def person_detection(box, confidence, color="#38bdf8"):
    x1, y1, x2, y2 = box
    return {
        "label": "person",
        "confidence": round(float(confidence), 3),
        "x": float(x1),
        "y": float(y1),
        "w": float(x2 - x1),
        "h": float(y2 - y1),
        "color": color,
    }


def recommendation(overall, harmony, compatibility):
    tips = []
    weakest = min(
        [
            ("color", harmony),
            ("compatibility", compatibility),
        ],
        key=lambda item: item[1],
    )[0]

    if overall >= 86:
        tips.append(f"This look is already cohesive at {overall}/100. Keep the main pieces and add one small accessory that repeats the strongest visible color.")
    elif weakest == "color":
        tips.append(f"Color harmony is the piece to improve first at {harmony}/100. Repeat one visible color from the top, bottom, or shoes so the outfit feels more connected.")
    elif weakest == "compatibility":
        tips.append(f"Item compatibility is the main opportunity at {compatibility}/100. Balance the relaxed piece with something cleaner, like structured pants, a sharper jacket, or a simpler outer layer.")

    if overall < 66:
        tips.append("Keep the change focused: swap one anchor piece first, then rescan before changing the whole look.")

    return " ".join(dict.fromkeys(tips))


def verdict(overall):
    if overall >= 86:
        return "Very cohesive"
    if overall >= 76:
        return "Strong match"
    if overall >= 66:
        return "Good base"
    return "Needs balance"


def analyze(image_path):
    image = Image.open(image_path).convert("RGB")
    width, height = image.size

    # Step 1: Detect people using YOLO (primary) or Faster RCNN (fallback)
    people = detect_people(image)

    # No person detected - return early with no scoring
    if len(people) == 0:
        return {
            "personDetected": False,
            "personCount": 0,
            "image": {"width": width, "height": height},
            "detections": [],
            "score": {
                "overall": 0,
                "colorHarmony": 0,
                "compatibility": 0,
                "verdict": "Waiting for full outfit",
            },
            "fitContext": "Position full outfit in frame",
            "recommendation": "",
        }

    # Multiple people detected - return early with no scoring
    if len(people) > 1:
        return {
            "personDetected": False,
            "personCount": len(people),
            "image": {"width": width, "height": height},
            "detections": [],
            "score": {
                "overall": 0,
                "colorHarmony": 0,
                "compatibility": 0,
                "verdict": "One person at a time",
            },
            "fitContext": "Position one full outfit in frame",
            "recommendation": "",
        }

    # Step 3: Process single person - extract clothing and calculate scores
    # Scoring order: Color Harmony (0.4 weight) + Item Compatibility (0.45 weight)

    confidence = people[0]["confidence"]
    box = people[0]["box"]
    x1, y1, x2, y2 = box
    x1 = clamp(x1, 0, width - 1)
    y1 = clamp(y1, 0, height - 1)
    x2 = clamp(x2, x1 + 1, width)
    y2 = clamp(y2, y1 + 1, height)

    box_width = x2 - x1
    box_height = y2 - y1
    full_outfit_visible = box_height >= height * 0.5 and box_width >= width * 0.14 and box_height > box_width * 0.85 and y2 >= height * 0.68

    if not full_outfit_visible:
        return {
            "personDetected": False,
            "personCount": 0,
            "image": {"width": width, "height": height},
            "detections": [],
            "score": {
                "overall": 0,
                "colorHarmony": 0,
                "compatibility": 0,
                "verdict": "Show full outfit",
            },
            "fitContext": "Move back to show outfit",
            "recommendation": "",
        }

    person_crop = image.crop((int(x1), int(y1), int(x2), int(y2)))
    clothing_detections, colors, crops = item_regions(person_crop, (x1, y1, x2, y2))
    labels = [item["label"] for item in clothing_detections]

    # Calculate outfit scores in priority order
    harmony = harmony_score(colors)  # Color harmony score (weight: 0.4)
    compatibility = compatibility_score(colors, labels, crops)  # Item compatibility score (weight: 0.45)
    
    overall = int(round((((harmony * 0.4) + (compatibility * 0.45)) / 0.85) * 100))
    harmony_pct = int(round(harmony * 100))
    compatibility_pct = int(round(compatibility * 100))

    return {
        "personDetected": True,
        "personCount": 1,
        "image": {"width": width, "height": height},
        "detections": [person_detection((x1, y1, x2, y2), confidence), *clothing_detections],
        "score": {
            "overall": overall,
            "colorHarmony": harmony_pct,
            "compatibility": compatibility_pct,
            "verdict": verdict(overall),
        },
        "fitContext": "Person detected",
        "recommendation": recommendation(overall, harmony_pct, compatibility_pct),
    }


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Missing image path"}))
        sys.exit(1)

    image_path = Path(sys.argv[1])
    if not image_path.exists():
        print(json.dumps({"error": f"Image not found: {image_path}"}))
        sys.exit(1)

    try:
        print(json.dumps(analyze(image_path)))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
