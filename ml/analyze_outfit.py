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


class GraphConv(nn.Module):
    def __init__(self, in_dim, out_dim):
        super().__init__()
        self.linear = nn.Linear(in_dim, out_dim)

    def forward(self, x, adjacency):
        return self.linear(adjacency @ x)


class ItemCompatibilityGNN(nn.Module):
    def __init__(self, in_dim=525, hidden_dim=256, dropout=0.2):
        super().__init__()
        self.gcn1 = GraphConv(in_dim, hidden_dim)
        self.gcn2 = GraphConv(hidden_dim, hidden_dim)
        self.dropout = nn.Dropout(dropout)
        self.graph_head = nn.Sequential(nn.Linear(hidden_dim, 128), nn.ReLU(), nn.Dropout(dropout), nn.Linear(128, 1))
        self.edge_head = nn.Sequential(nn.Linear(hidden_dim * 2, 128), nn.ReLU(), nn.Dropout(dropout), nn.Linear(128, 1))

    def forward(self, x, adjacency):
        hidden = torch.relu(self.gcn1(x, adjacency))
        hidden = self.dropout(hidden)
        hidden = torch.relu(self.gcn2(hidden, adjacency))
        graph_score = torch.sigmoid(self.graph_head(hidden.mean(dim=0))).squeeze()
        return graph_score


def one_hot_category(label):
    vector = np.zeros(len(CATEGORY_TO_ID), dtype=np.float32)
    index = CATEGORY_TO_ID.get(label, CATEGORY_TO_ID["accessory"])
    vector[index] = 1.0
    return vector


def pseudo_visual_embedding(rgb):
    hsv = rgb_to_hsv(rgb)
    base = np.array(
        [
            rgb[0] / 255.0,
            rgb[1] / 255.0,
            rgb[2] / 255.0,
            hsv[0] / 360.0,
            hsv[1],
            hsv[2],
            float(np.mean(rgb)) / 255.0,
            float(np.std(rgb)) / 128.0,
        ],
        dtype=np.float32,
    )
    tiled = np.tile(base, 64)
    return tiled[:512].astype(np.float32)


def gnn_compatibility_score(colors, labels):
    if not GNN_MODEL_PATH.exists() or len(colors) < 2:
        return None

    model = ItemCompatibilityGNN()
    model.load_state_dict(torch.load(GNN_MODEL_PATH, map_location="cpu"))
    model.eval()

    node_features = []
    for color, label in zip(colors, labels):
        hsv = rgb_to_hsv(color)
        color_features = np.array(
            [hsv[0], hsv[1] * 255.0, hsv[2] * 255.0, 0.0, 0.0, 0.0],
            dtype=np.float32,
        )
        feature = np.concatenate([pseudo_visual_embedding(color), color_features, one_hot_category(label)])
        node_features.append(feature)

    x = torch.tensor(np.stack(node_features), dtype=torch.float32)
    count = x.shape[0]
    adjacency = torch.ones((count, count), dtype=torch.float32)
    degree = adjacency.sum(dim=1)
    degree_inv_sqrt = torch.diag(torch.pow(degree, -0.5))
    adjacency = degree_inv_sqrt @ adjacency @ degree_inv_sqrt

    with torch.no_grad():
        return float(model(x, adjacency).item())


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


def lighting_score(image):
    arr = np.asarray(image.convert("RGB"), dtype=np.float32)
    luminance = (0.2126 * arr[:, :, 0]) + (0.7152 * arr[:, :, 1]) + (0.0722 * arr[:, :, 2])
    mean = float(luminance.mean())
    contrast = float(luminance.std())
    too_dark = float((luminance < 35).mean())
    too_bright = float((luminance > 235).mean())

    exposure = 1.0 - min(1.0, abs(mean - 135.0) / 135.0)
    contrast_score = min(1.0, contrast / 62.0)
    clipping_penalty = min(0.45, (too_dark + too_bright) * 0.9)
    return clamp(((exposure * 0.62) + (contrast_score * 0.38) - clipping_penalty), 0.0, 1.0)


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


def harmony_score(colors):
    hsv = [rgb_to_hsv(color) for color in colors]
    pair_scores = []

    for i in range(len(hsv)):
        for j in range(i + 1, len(hsv)):
            distance = hue_distance(hsv[i][0], hsv[j][0])
            saturation_balance = 1.0 - min(1.0, abs(float(hsv[i][1]) - float(hsv[j][1])))
            value_balance = 1.0 - min(1.0, abs(float(hsv[i][2]) - float(hsv[j][2])))

            if distance < 35:
                hue_score = 0.96
            elif 165 <= distance <= 195:
                hue_score = 0.9
            elif 95 <= distance <= 145:
                hue_score = 0.78
            elif distance < 70:
                hue_score = 0.68
            else:
                hue_score = 0.48

            pair_scores.append((hue_score * 0.65) + (saturation_balance * 0.2) + (value_balance * 0.15))

    return float(np.mean(pair_scores)) if pair_scores else 0.0


def compatibility_score(colors, labels):
    hsv = [rgb_to_hsv(color) for color in colors]
    values = np.array([color[2] for color in hsv], dtype=np.float32)
    saturations = np.array([color[1] for color in hsv], dtype=np.float32)
    hues = np.array([color[0] for color in hsv], dtype=np.float32)

    contrast = clamp(float(values.max() - values.min()) * 1.25, 0.0, 1.0)
    saturation_control = 1.0 - clamp(float(saturations.std()) * 1.7, 0.0, 1.0)
    hue_spread = np.mean([hue_distance(a, b) for i, a in enumerate(hues) for b in hues[i + 1 :]])
    palette_intent = 0.9 if hue_spread < 55 or 145 <= hue_spread <= 205 else 0.68

    heuristic = float((contrast * 0.3) + (saturation_control * 0.32) + (palette_intent * 0.38))
    gnn_score = gnn_compatibility_score(colors, labels)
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
    for label, bounds, color in regions:
        left = int(width * bounds[0])
        top = int(height * bounds[1])
        right = int(width * bounds[2])
        bottom = int(height * bounds[3])
        crop = person_crop.crop((left, top, right, bottom))
        colors.append(dominant_color(crop))
        detections.append(
            {
                "label": label,
                "confidence": 0.74,
                "x": absolute_x + left,
                "y": absolute_y + top,
                "w": right - left,
                "h": bottom - top,
                "color": color,
            }
        )

    return detections, colors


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


def recommendation(overall, harmony, compatibility, lighting):
    tips = []
    weakest = min(
        [
            ("color", harmony),
            ("compatibility", compatibility),
            ("lighting", lighting),
        ],
        key=lambda item: item[1],
    )[0]

    if overall >= 86:
        tips.append(f"This look is already cohesive at {overall}/100. Keep the main pieces and add one small accessory that repeats the strongest visible color.")
    elif weakest == "color":
        tips.append(f"Color harmony is the piece to improve first at {harmony}/100. Repeat one visible color from the top, bottom, or shoes so the outfit feels more connected.")
    elif weakest == "compatibility":
        tips.append(f"Item compatibility is the main opportunity at {compatibility}/100. Balance the relaxed piece with something cleaner, like structured pants, a sharper jacket, or a simpler outer layer.")
    else:
        tips.append(f"Lighting is holding the read back at {lighting}/100. Move toward softer, brighter light before changing the outfit itself.")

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
    
    # Step 1: Calculate lighting score (applied last in overall score with 0.15 weight)
    lighting = lighting_score(image)
    lighting_pct = int(round(lighting * 100))
    
    # Step 2: Detect people using YOLO (primary) or Faster RCNN (fallback)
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
                "lighting": 0,
                "verdict": "Waiting for full outfit",
            },
            "fitContext": "Position full outfit in frame",
            "recommendation": "",
        }

    # Multiple people detected - return early with no scoring
    if len(people) > 1:
        return {
            "personDetected": True,
            "personCount": len(people),
            "image": {"width": width, "height": height},
            "detections": [person_detection(person["box"], person["confidence"]) for person in people],
            "score": {
                "overall": 0,
                "colorHarmony": 0,
                "compatibility": 0,
                "lighting": 0,
                "verdict": "Waiting for full outfit",
            },
            "fitContext": "Position one full outfit in frame",
            "recommendation": "",
        }

    # Step 3: Process single person - extract clothing and calculate scores
    # Scoring order: Color Harmony (0.4 weight) → Item Compatibility (0.45 weight) → Lighting (0.15 weight)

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
            "personDetected": True,
            "personCount": 1,
            "image": {"width": width, "height": height},
            "detections": [person_detection((x1, y1, x2, y2), confidence)],
            "score": {
                "overall": 0,
                "colorHarmony": 0,
                "compatibility": 0,
                "lighting": 0,
                "verdict": "Show full outfit",
            },
            "fitContext": "Move back to show outfit",
            "recommendation": "",
        }

    person_crop = image.crop((int(x1), int(y1), int(x2), int(y2)))
    clothing_detections, colors = item_regions(person_crop, (x1, y1, x2, y2))
    labels = [item["label"] for item in clothing_detections]

    # Calculate outfit scores in priority order
    harmony = harmony_score(colors)  # Color harmony score (weight: 0.4)
    compatibility = compatibility_score(colors, labels)  # Item compatibility score (weight: 0.45)
    
    # Overall score calculation: lighting is weighted least (0.15) and applied last
    overall = int(round(((harmony * 0.4) + (compatibility * 0.45) + (lighting * 0.15)) * 100))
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
            "lighting": lighting_pct,
            "verdict": verdict(overall),
        },
        "fitContext": "Person detected",
        "recommendation": recommendation(overall, harmony_pct, compatibility_pct, lighting_pct),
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
