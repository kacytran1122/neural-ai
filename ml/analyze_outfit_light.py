import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

YOLO_PERSON_CLASS_ID = 0
YOLO_MODEL_NAME = os.getenv("YOLO_MODEL_NAME", "yolov8s.pt")
YOLO_MIN_PERSON_CONFIDENCE = float(os.getenv("YOLO_MIN_PERSON_CONFIDENCE", "0.25"))
_YOLO_MODEL = None
_YOLO_LOAD_FAILED = False


def clamp(value, low, high):
    return max(low, min(high, value))


def yolo_available():
    return not _YOLO_LOAD_FAILED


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


def detect_people_with_yolo(image):
    model = load_yolo_model()
    if model is None:
        return None

    try:
        results = model.predict(image, imgsz=640, conf=YOLO_MIN_PERSON_CONFIDENCE, verbose=False)
    except Exception:
        return None

    people = []
    for result in results:
        boxes = getattr(result, "boxes", None)
        if boxes is None:
            continue

        for box in boxes:
            class_id = int(box.cls[0])
            confidence = float(box.conf[0])
            if class_id != YOLO_PERSON_CLASS_ID or confidence < YOLO_MIN_PERSON_CONFIDENCE:
                continue

            x1, y1, x2, y2 = [float(value) for value in box.xyxy[0].tolist()]
            area = max(0.0, x2 - x1) * max(0.0, y2 - y1)
            people.append((area, confidence, [x1, y1, x2, y2]))

    people.sort(reverse=True, key=lambda item: item[0])
    return [{"confidence": confidence, "box": person_box} for _, confidence, person_box in people]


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


def _rgb_to_lab(rgb):
    """Convert uint8 RGB → CIELab for perceptually-uniform color distance."""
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
    """True if the color is achromatic — grey, white, black, beige, navy."""
    _, s, v = hsv
    return s < 0.18 or v < 0.10


def hue_distance(a, b):
    diff = abs(float(a) - float(b))
    return min(diff, 360 - diff)


def dominant_color(region):
    pixels = np.asarray(region.convert("RGB"), dtype=np.uint8).reshape(-1, 3)
    if len(pixels) == 0:
        return np.array([128, 128, 128], dtype=np.uint8)

    sample_stride = max(1, len(pixels) // 10000)
    pixels = pixels[::sample_stride]
    quantized = (pixels // 32).astype(np.int16)
    bins, counts = np.unique(quantized, axis=0, return_counts=True)
    winner = bins[int(np.argmax(counts))]
    mask = np.all(quantized == winner, axis=1)
    return pixels[mask].mean(axis=0).astype(np.uint8)


def dominant_color_no_skin(region, background=None):
    """dominant_color with skin-toned and background pixels removed.

    Skin pixels satisfy R > G > B with a warm cast (covers light-to-medium
    tones). If *background* (array-like RGB) is provided, pixels within
    colour distance 40 of it are also excluded so walls don't dominate.
    Falls back to the full pixel set when filtering would leave too few pixels.
    """
    pixels = np.asarray(region.convert("RGB"), dtype=np.uint8).reshape(-1, 3)
    if len(pixels) == 0:
        return np.array([128, 128, 128], dtype=np.uint8)

    sample_stride = max(1, len(pixels) // 10000)
    pixels = pixels[::sample_stride]

    r = pixels[:, 0].astype(np.int16)
    g = pixels[:, 1].astype(np.int16)
    b = pixels[:, 2].astype(np.int16)
    is_skin = (r > g) & (g > b) & ((r - b) > 25) & (r > 90) & (r < 245)
    work = pixels[~is_skin]
    if len(work) < len(pixels) * 0.25:
        work = pixels

    if background is not None:
        bg = np.asarray(background, dtype=np.float32)
        dist = np.linalg.norm(work.astype(np.float32) - bg, axis=1)
        non_bg = work[dist > 40]
        if len(non_bg) >= len(work) * 0.20:
            work = non_bg

    quantized = (work // 32).astype(np.int16)
    bins, counts = np.unique(quantized, axis=0, return_counts=True)
    winner = bins[int(np.argmax(counts))]
    mask = np.all(quantized == winner, axis=1)
    return work[mask].mean(axis=0).astype(np.uint8)


def average_color(region):
    pixels = np.asarray(region.convert("RGB"), dtype=np.float32).reshape(-1, 3)
    if len(pixels) == 0:
        return np.array([128, 128, 128], dtype=np.float32)
    sample_stride = max(1, len(pixels) // 10000)
    return pixels[::sample_stride].mean(axis=0)


def color_distance(a, b):
    return float(np.linalg.norm(np.asarray(a, dtype=np.float32) - np.asarray(b, dtype=np.float32)))


def color_spread(color):
    return float(np.max(color) - np.min(color))


def region_has_clothing_signal(region, background):
    color = average_color(region)
    return color_distance(color, background) > 26 or color_spread(color) > 28


def largest_component_box(mask):
    height, width = mask.shape
    scale = max(1, int(max(width, height) / 260))
    small = mask[::scale, ::scale]
    small_height, small_width = small.shape
    visited = np.zeros_like(small, dtype=bool)
    best = None

    for start_y in range(small_height):
        for start_x in range(small_width):
            if visited[start_y, start_x] or not small[start_y, start_x]:
                continue

            stack = [(start_x, start_y)]
            visited[start_y, start_x] = True
            count = 0
            min_x = max_x = start_x
            min_y = max_y = start_y

            while stack:
                x, y = stack.pop()
                count += 1
                min_x = min(min_x, x)
                max_x = max(max_x, x)
                min_y = min(min_y, y)
                max_y = max(max_y, y)

                for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                    if 0 <= nx < small_width and 0 <= ny < small_height and not visited[ny, nx] and small[ny, nx]:
                        visited[ny, nx] = True
                        stack.append((nx, ny))

            if best is None or count > best[0]:
                best = (count, min_x, min_y, max_x, max_y)

    if best is None:
        return None, 0

    count, min_x, min_y, max_x, max_y = best
    return (
        [
            float(min_x * scale),
            float(min_y * scale),
            float(min(width, (max_x + 1) * scale)),
            float(min(height, (max_y + 1) * scale)),
        ],
        count * scale * scale,
    )


def estimate_person_box(image):
    width, height = image.size
    yolo_people = detect_people_with_yolo(image)
    if yolo_people:
        people = []
        for person in yolo_people:
            x1, y1, x2, y2 = person["box"]
            clamped_box = [
                float(clamp(x1, 0, width - 1)),
                float(clamp(y1, 0, height - 1)),
                float(clamp(x2, x1 + 1, width)),
                float(clamp(y2, y1 + 1, height)),
            ]
            people.append({"confidence": person["confidence"], "box": clamped_box})

        if len(people) != 1:
            return None, 0.0, people

        return people[0]["box"], people[0]["confidence"], people

    arr = np.asarray(image.convert("RGB"), dtype=np.float32)
    gray = arr.mean(axis=2)
    image_contrast = float(gray.std())

    if image_contrast < 6:
        return None, 0.0, []

    border = np.concatenate(
        [
            arr[: max(1, height // 12), :, :].reshape(-1, 3),
            arr[-max(1, height // 12) :, :, :].reshape(-1, 3),
            arr[:, : max(1, width // 12), :].reshape(-1, 3),
            arr[:, -max(1, width // 12) :, :].reshape(-1, 3),
        ],
        axis=0,
    )
    background = np.median(border, axis=0)
    distance = np.linalg.norm(arr - background, axis=2)
    channel_spread = arr.max(axis=2) - arr.min(axis=2)

    threshold = max(24.0, float(np.percentile(distance, 62)))
    mask = (distance > threshold) | (channel_spread > 42)

    yy, xx = np.where(mask)
    foreground_ratio = len(xx) / float(width * height)
    if foreground_ratio < 0.015 or foreground_ratio > 0.72:
        return None, 0.0, []

    component_box, component_area = largest_component_box(mask)
    if component_box is not None and component_area > width * height * 0.025:
        x1, y1, x2, y2 = component_box
    else:
        col_hits = mask.sum(axis=0)
        row_hits = mask.sum(axis=1)
        active_cols = np.where(col_hits > height * 0.018)[0]
        active_rows = np.where(row_hits > width * 0.018)[0]

        if len(active_cols) < width * 0.08 or len(active_rows) < height * 0.12:
            return None, 0.0, []

        x1 = int(active_cols.min())
        x2 = int(active_cols.max())
        y1 = int(active_rows.min())
        y2 = int(active_rows.max())

    pad_x = int((x2 - x1) * 0.12)
    pad_y = int((y2 - y1) * 0.08)
    x1 = clamp(x1 - pad_x, 0, width - 1)
    x2 = clamp(x2 + pad_x, x1 + 1, width)
    y1 = clamp(y1 - pad_y, 0, height - 1)
    y2 = clamp(y2 + pad_y, y1 + 1, height)

    if (x2 - x1) < width * 0.12 or (y2 - y1) < height * 0.18:
        return None, 0.0, []

    box_width = x2 - x1
    box_height = y2 - y1
    box_area_ratio = (box_width * box_height) / float(width * height)
    foreground_density = foreground_ratio / max(box_area_ratio, 0.01)
    is_reclined = box_width > box_height * 1.15
    if is_reclined:
        looks_like_person = box_width >= width * 0.52 and height * 0.2 <= box_height <= height * 0.72
    else:
        looks_like_person = box_height >= height * 0.35 and box_width >= width * 0.14 and box_height > box_width * 0.85

    if not looks_like_person or foreground_density < 0.08:
        return None, 0.0, []

    box = [float(x1), float(y1), float(x2), float(y2)]
    return box, 0.72, [{"confidence": 0.72, "box": box}]


def _hue_harmony_score(d: float) -> float:
    """Map circular hue distance (0–180) to a colour-theory harmony score.

    Rules (standard Itten / RYB wheel approximations on the HSV wheel):
      Analogous          d <  30°  → 0.95  very harmonious
      Analogous-wide  30–50°       → 0.82
      Complementary  155–180°      → 0.90  high contrast but intentional
      Split-comp     130–155°      → 0.78
      Triadic         80–100°      → 0.72  (120° ± 20°)
      Square / tetrad 80–100°      → 0.70  overlaps triadic
      Near-neutral    50– 80°      → 0.55  awkward middle ground
      Discordant      100–130°     → 0.45
    """
    if d < 30:
        return 0.95
    if d < 50:
        return 0.82
    if d < 80:
        return 0.55
    if d < 100:
        return 0.72   # triadic / square
    if d < 130:
        return 0.45   # discordant
    if d < 155:
        return 0.78   # split-complementary
    return 0.90       # complementary (155–180°)


def harmony_score(colors):
    """Compute outfit colour harmony using CIELab + colour-theory hue rules.

    Neutral colours (grey, white, black, beige) are treated as universally
    compatible and contribute a fixed 0.90 to every pair they appear in.
    The final score weights hue theory (60%), perceptual Lab distance (20%),
    saturation balance (12%), and value contrast (8%).
    """
    if len(colors) < 2:
        return 0.0

    hsv_list = [rgb_to_hsv(c) for c in colors]
    lab_list = [_rgb_to_lab(c) for c in colors]
    scores = []

    for i in range(len(hsv_list)):
        for j in range(i + 1, len(hsv_list)):
            # Neutrals are compatible with any colour
            if _is_neutral(hsv_list[i]) or _is_neutral(hsv_list[j]):
                scores.append(0.90)
                continue

            d_hue = hue_distance(hsv_list[i][0], hsv_list[j][0])
            hue_s = _hue_harmony_score(d_hue)

            # CIELab perceptual distance (lower = more similar = harmonious for analogous)
            lab_dist = float(np.linalg.norm(lab_list[i] - lab_list[j]))
            # Normalise: ΔE ≈ 0 (identical) … 100+ (maximally different)
            # Analogous palettes have low ΔE; complementary can still be high
            lab_harmony = 1.0 - min(1.0, lab_dist / 80.0)
            # For complementary pairs (high hue score despite high ΔE), blend differently
            if d_hue >= 130:
                lab_harmony = max(lab_harmony, 0.55)  # contrast is intentional

            sat_i, sat_j = float(hsv_list[i][1]), float(hsv_list[j][1])
            val_i, val_j = float(hsv_list[i][2]), float(hsv_list[j][2])
            sat_balance = 1.0 - min(1.0, abs(sat_i - sat_j) * 1.4)
            val_balance = 1.0 - min(1.0, abs(val_i - val_j) * 1.2)

            pair = hue_s * 0.60 + lab_harmony * 0.20 + sat_balance * 0.12 + val_balance * 0.08
            scores.append(pair)

    return float(np.mean(scores)) if scores else 0.0


def compatibility_score(colors):
    if len(colors) < 2:
        return 0.5
    hsv = [rgb_to_hsv(color) for color in colors]
    values = np.array([color[2] for color in hsv], dtype=np.float32)
    saturations = np.array([color[1] for color in hsv], dtype=np.float32)
    hues = np.array([color[0] for color in hsv], dtype=np.float32)

    contrast = clamp(float(values.max() - values.min()) * 1.25, 0.0, 1.0)
    saturation_control = 1.0 - clamp(float(saturations.std()) * 1.7, 0.0, 1.0)
    pairs = [hue_distance(a, b) for i, a in enumerate(hues) for b in hues[i + 1:]]
    hue_spread = float(np.mean(pairs)) if pairs else 90.0
    palette_intent = 0.9 if hue_spread < 55 or 145 <= hue_spread <= 205 else 0.68
    return float((contrast * 0.3) + (saturation_control * 0.32) + (palette_intent * 0.38))


# Formality scores 0.0 (most casual) → 1.0 (most formal).
# Garment types not in this table fall back to the neutral midpoint (0.5).
GARMENT_FORMALITY: dict = {
    "blazer":         0.90,
    "dress shirt":    0.85,
    "jacket":         0.80,
    "dress trousers": 0.90,
    "chinos":         0.70,
    "cardigan":       0.60,
    "polo shirt":     0.55,
    "sweater":        0.55,
    "skirt":          0.55,
    "jeans":          0.45,
    "t-shirt":        0.30,
    "sweatshirt":     0.25,
    "shorts":         0.25,
    "hoodie":         0.20,
    "tank top":       0.15,
    "leggings":       0.15,
    "joggers":        0.10,
}


def garment_formality_score(clothing_types: list) -> float:
    """Score 0–1 based on how well garment formality levels match.

    Uses the maximum pairwise formality difference across all detected pieces.
    A blazer (0.90) paired with joggers (0.10) → diff 0.80 → score ~0.04.
    A blazer (0.90) paired with chinos (0.70) → diff 0.20 → score ~0.76.
    Returns 1.0 when fewer than two classified types are available.
    """
    scores = [GARMENT_FORMALITY.get(ct, 0.5) for ct in clothing_types if ct]
    if len(scores) < 2:
        return 1.0
    max_diff = max(abs(a - b) for i, a in enumerate(scores) for b in scores[i + 1:])
    return float(max(0.0, 1.0 - max_diff * 1.2))


def item_regions(person_crop, person_box, keypoints=None, background=None):
    """Extract top/bottom clothing regions from the person crop.

    When *full_image* (the original PIL image) is supplied, attempts to use
    YOLO-Pose keypoints to derive exact shoulder/hip-aligned crop bounds.
    Falls back to fixed percentage heuristics when pose detection fails or
    when the pose model is unavailable.
    """
    width, height = person_crop.size
    x1, y1, _, _ = person_box
    absolute_x = int(x1)
    absolute_y = int(y1)

    top_bounds    = None
    bottom_bounds = None

    # ── Attempt pose-based bounds ─────────────────────────────────────────
    if keypoints is not None and width <= height * 1.15:
        # Only apply pose split for upright poses; reclined poses use heuristic.
        try:
            from pose_regions import bounds_from_keypoints
            top_bounds, bottom_bounds = bounds_from_keypoints(keypoints, person_box)
        except Exception:
            pass

    # ── Fall back to fixed heuristics ─────────────────────────────────────
    if top_bounds is None or bottom_bounds is None:
        if width > height * 1.15:
            # Reclined pose: split left/right across the frame.
            top_bounds    = (0.12, 0.22, 0.42, 0.76)
            bottom_bounds = (0.42, 0.22, 0.78, 0.76)
        else:
            # Upright pose.
            # Previous values (y: 0.15–0.52 / 0.58–0.82) put the top box in
            # the face and missed the shirt hem. Corrected to shoulder–hip range.
            top_bounds    = (0.15, 0.20, 0.85, 0.65)
            bottom_bounds = (0.18, 0.60, 0.82, 0.92)

    regions = [
        ("top",    top_bounds,    "#38bdf8"),
        ("bottom", bottom_bounds, "#f97316"),
    ]

    detections = []
    colors = []
    for label, bounds, color in regions:
        left = int(width * bounds[0])
        top = int(height * bounds[1])
        right = int(width * bounds[2])
        bottom = int(height * bounds[3])
        crop = person_crop.crop((left, top, right, bottom))
        dominant = dominant_color_no_skin(crop, background=background)
        colors.append(dominant)
        r, g, b = int(dominant[0]), int(dominant[1]), int(dominant[2])
        det = {
            "label": label,
            "confidence": 0.7,
            "x": absolute_x + left,
            "y": absolute_y + top,
            "w": right - left,
            "h": bottom - top,
            "color": color,
            "clothingColor": f"#{r:02x}{g:02x}{b:02x}",
        }
        try:
            from clothing_classifier import classify_region
            ct, ct_conf = classify_region(crop, label)
            if ct and ct_conf >= 0.3:
                det["clothingType"] = ct
        except Exception:
            pass
        detections.append(det)

    return detections, colors


def person_detection(box, confidence, color="#38bdf8"):
    x1, y1, x2, y2 = box
    return {
        "label": "person",
        "confidence": round(float(confidence), 2),
        "x": float(x1),
        "y": float(y1),
        "w": float(x2 - x1),
        "h": float(y2 - y1),
        "color": color,
    }


def verdict(overall):
    if overall >= 86:
        return "Very cohesive"
    if overall >= 76:
        return "Strong match"
    if overall >= 66:
        return "Good base"
    return "Needs balance"


def recommendation(overall, harmony, compatibility, pose):
    tips = []
    pose_note = "From this reclined angle, " if pose == "reclined" else ""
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

    if pose_note and overall < 76:
        tips.append(f"{pose_note}rescan from a steadier angle so the top and bottom read clearly together.")
    focus_tip = "Keep the change focused: swap one anchor piece first, then rescan before changing the whole look."
    if overall < 66 and focus_tip not in tips:
        tips.append(focus_tip)

    return " ".join(dict.fromkeys(tips))


def analyze(image_path):
    image = Image.open(image_path).convert("RGB")
    width, height = image.size
    box, confidence, people = estimate_person_box(image)

    if box is None:
        if people:
            return {
                "personDetected": False,
                "personCount": len(people),
                "image": {"width": width, "height": height},
                "detections": [],
                "score": {"overall": 0, "colorHarmony": 0, "compatibility": 0, "verdict": "One person at a time"},
                "fitContext": "Position one full outfit in frame",
                "recommendation": "",
            }

        return {
            "personDetected": False,
            "personCount": 0,
            "image": {"width": width, "height": height},
            "detections": [],
            "score": {"overall": 0, "colorHarmony": 0, "compatibility": 0, "verdict": "Waiting for full outfit"},
            "fitContext": "Position full outfit in frame",
            "recommendation": "",
        }

    x1, y1, x2, y2 = box
    box_width = x2 - x1
    box_height = y2 - y1
    is_reclined = box_width > box_height * 1.15
    coverage_ratio = box_width / width if is_reclined else box_height / height
    cross_axis_ratio = box_height / height if is_reclined else box_width / width
    bottom_visible = x2 > width * 0.62 if is_reclined else y2 > height * 0.65
    person_crop = image.crop((int(x1), int(y1), int(x2), int(y2)))
    background = average_color(
        image.crop(
            (
                0,
                0,
                width,
                max(8, int(height * 0.08)),
            )
        )
    )
    if is_reclined:
        top_region    = person_crop.crop((int(box_width * 0.12), int(box_height * 0.22), int(box_width * 0.42), int(box_height * 0.76)))
        bottom_region = person_crop.crop((int(box_width * 0.42), int(box_height * 0.22), int(box_width * 0.78), int(box_height * 0.76)))
    else:
        top_region    = person_crop.crop((int(box_width * 0.28), int(box_height * 0.15), int(box_width * 0.72), int(box_height * 0.52)))
        bottom_region = person_crop.crop((int(box_width * 0.28), int(box_height * 0.58), int(box_width * 0.72), int(box_height * 0.82)))

    top_signal    = region_has_clothing_signal(top_region, background)
    bottom_signal = region_has_clothing_signal(bottom_region, background)
    has_top = cross_axis_ratio >= 0.2 and top_signal
    has_bottom = coverage_ratio >= 0.35 and bottom_visible and bottom_signal

    if not has_top:
        return {
            "personDetected": False,
            "personCount": 0,
            "image": {"width": width, "height": height},
            "detections": [],
            "score": {"overall": 0, "colorHarmony": 0, "compatibility": 0, "verdict": "Show top and bottom"},
            "fitContext": "Move back to show outfit",
            "recommendation": "",
        }

    if not has_bottom:
        # Top is visible but bottom is out of frame — surface detections for
        # what we can see without generating a misleading outfit score.
        kps = None
        try:
            from pose_regions import extract_keypoints
            kps = extract_keypoints(image, box)
        except Exception:
            pass

        clothing_detections, _ = item_regions(person_crop, box, keypoints=kps)
        top_det = [d for d in clothing_detections if d["label"] == "top"]
        viz_detections = [person_detection(box, confidence)] + top_det

        try:
            from pose_guide import analyze_pose
            pose_guide = analyze_pose(kps, box, (width, height))
            # Always flag that more of the body needs to be in frame
            if "Step back" not in " ".join(pose_guide["suggestions"]):
                pose_guide["suggestions"] = ["Step back to show your full outfit"] + pose_guide["suggestions"][:1]
            pose_guide["ready"] = False
        except Exception:
            pose_guide = {"quality": 0, "suggestions": ["Step back to show your full outfit"], "ready": False}

        return {
            "personDetected": True,
            "personCount": 1,
            "image": {"width": width, "height": height},
            "detections": viz_detections,
            "score": {"overall": 0, "colorHarmony": 0, "compatibility": 0, "verdict": "Top only visible"},
            "fitContext": "Top detected — step back to score full outfit",
            "coverage": "top_only",
            "recommendation": "",
            "poseGuide": pose_guide,
        }

    # Run pose detection once — shared by crop-bound calculation and body-part viz.
    kps = None
    try:
        from pose_regions import extract_keypoints
        kps = extract_keypoints(image, box)
        print(f"[pose] extract_keypoints returned {'array shape ' + str(kps.shape) if kps is not None else 'None'}", flush=True)
    except Exception as e:
        print(f"[pose] extract_keypoints exception: {e}", flush=True)

    clothing_detections, colors = item_regions(person_crop, box, keypoints=kps, background=background)
    harmony = harmony_score(colors)
    compatibility = compatibility_score(colors)
    # Blend garment-type formality into compatibility when CLIP has classified
    # at least two pieces (60 % colour-based, 40 % formality-based).
    clothing_types = [d.get("clothingType") for d in clothing_detections if d.get("clothingType")]
    if len(clothing_types) >= 2:
        compatibility = compatibility * 0.6 + garment_formality_score(clothing_types) * 0.4
    overall = int(round((((harmony * 0.4) + (compatibility * 0.45)) / 0.85) * 100))
    harmony_pct = int(round(harmony * 100))
    compatibility_pct = int(round(compatibility * 100))

    # Build per-body-part detections for visualization.
    # Falls back to simple top/bottom boxes if pose is unavailable.
    part_dets = []
    if kps is not None:
        try:
            from pose_regions import body_part_boxes
            part_dets = body_part_boxes(kps, box, image,
                                        dominant_color_fn=lambda crop: dominant_color_no_skin(crop, background=background))
            print(f"[pose] body_part_boxes returned {len(part_dets)} dets: {[d['label'] for d in part_dets]}", flush=True)
        except Exception as e:
            print(f"[pose] body_part_boxes exception: {e}", flush=True)
    else:
        print("[pose] skipping body_part_boxes — kps is None", flush=True)
    viz_detections = ([person_detection(box, confidence)]
                      + (part_dets if part_dets else clothing_detections))

    try:
        from pose_guide import analyze_pose
        pose_guide = analyze_pose(kps, box, (width, height))
    except Exception:
        pose_guide = {"quality": 100, "suggestions": [], "ready": True}

    return {
        "personDetected": True,
        "personCount": 1,
        "image": {"width": width, "height": height},
        "detections": viz_detections,
        "score": {
            "overall": overall,
            "colorHarmony": harmony_pct,
            "compatibility": compatibility_pct,
            "verdict": verdict(overall),
        },
        "fitContext": "Reclined outfit analysis" if is_reclined else "Live outfit analysis",
        "recommendation": recommendation(overall, harmony_pct, compatibility_pct, "reclined" if is_reclined else "upright"),
        "poseGuide": pose_guide,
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
