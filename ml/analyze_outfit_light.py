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


def dominant_color_no_skin(region):
    """dominant_color with skin-toned pixels removed before sampling.

    Skin pixels satisfy R > G > B with a warm cast (covers light-to-medium
    tones). Falls back to the full pixel set if >75% would be filtered.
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
    non_skin = pixels[~is_skin]

    work = non_skin if len(non_skin) >= len(pixels) * 0.25 else pixels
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
    if yolo_people is not None:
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
        looks_like_person = box_height >= height * 0.5 and box_width >= width * 0.14 and box_height > box_width * 0.85

    if not looks_like_person or foreground_density < 0.08:
        return None, 0.0, []

    box = [float(x1), float(y1), float(x2), float(y2)]
    return box, 0.72, [{"confidence": 0.72, "box": box}]


def harmony_score(colors):
    hsv = [rgb_to_hsv(color) for color in colors]
    scores = []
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

            scores.append((hue_score * 0.65) + (saturation_balance * 0.2) + (value_balance * 0.15))

    return float(np.mean(scores)) if scores else 0.0


def compatibility_score(colors):
    hsv = [rgb_to_hsv(color) for color in colors]
    values = np.array([color[2] for color in hsv], dtype=np.float32)
    saturations = np.array([color[1] for color in hsv], dtype=np.float32)
    hues = np.array([color[0] for color in hsv], dtype=np.float32)

    contrast = clamp(float(values.max() - values.min()) * 1.25, 0.0, 1.0)
    saturation_control = 1.0 - clamp(float(saturations.std()) * 1.7, 0.0, 1.0)
    hue_spread = np.mean([hue_distance(a, b) for i, a in enumerate(hues) for b in hues[i + 1 :]])
    palette_intent = 0.9 if hue_spread < 55 or 145 <= hue_spread <= 205 else 0.68
    return float((contrast * 0.3) + (saturation_control * 0.32) + (palette_intent * 0.38))


def item_regions(person_crop, person_box):
    width, height = person_crop.size
    x1, y1, _, _ = person_box
    absolute_x = int(x1)
    absolute_y = int(y1)

    if width > height * 1.15:
        # Reclined pose: split left/right across the frame.
        # Kept wider horizontally because hands lie along the body axis in this pose.
        regions = [
            ("top",    (0.12, 0.22, 0.42, 0.76), "#38bdf8"),
            ("bottom", (0.42, 0.22, 0.78, 0.76), "#f97316"),
        ]
    else:
        # Upright pose.
        # Horizontal bounds are kept tight (28-72%) to exclude arms and hands,
        # which typically appear near the sides of the person bounding box.
        # A 6% gap between top (ends at 52%) and bottom (starts at 58%) prevents
        # the shirt hem from being read as part of the trousers.
        regions = [
            ("top",    (0.28, 0.15, 0.72, 0.52), "#38bdf8"),
            ("bottom", (0.28, 0.58, 0.72, 0.82), "#f97316"),
        ]

    detections = []
    colors = []
    for label, bounds, color in regions:
        left = int(width * bounds[0])
        top = int(height * bounds[1])
        right = int(width * bounds[2])
        bottom = int(height * bounds[3])
        crop = person_crop.crop((left, top, right, bottom))
        colors.append(dominant_color_no_skin(crop))
        detections.append(
            {
                "label": label,
                "confidence": 0.7,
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
    if overall < 66 and tips[-1] != "Keep the change focused: swap one anchor piece first, then rescan before changing the whole look.":
        tips.append("Keep the change focused: swap one anchor piece first, then rescan before changing the whole look.")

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
    bottom_visible = x2 > width * 0.68 if is_reclined else y2 > height * 0.72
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

    has_top_and_bottom = (
        coverage_ratio >= 0.56
        and cross_axis_ratio >= 0.2
        and bottom_visible
        and region_has_clothing_signal(top_region, background)
        and region_has_clothing_signal(bottom_region, background)
    )

    if not has_top_and_bottom:
        return {
            "personDetected": False,
            "personCount": 0,
            "image": {"width": width, "height": height},
            "detections": [],
            "score": {"overall": 0, "colorHarmony": 0, "compatibility": 0, "verdict": "Show top and bottom"},
            "fitContext": "Move back to show outfit",
            "recommendation": "",
        }

    clothing_detections, colors = item_regions(person_crop, box)
    harmony = harmony_score(colors)
    compatibility = compatibility_score(colors)
    overall = int(round((((harmony * 0.4) + (compatibility * 0.45)) / 0.85) * 100))
    harmony_pct = int(round(harmony * 100))
    compatibility_pct = int(round(compatibility * 100))

    return {
        "personDetected": True,
        "personCount": 1,
        "image": {"width": width, "height": height},
        "detections": [person_detection(box, confidence), *clothing_detections],
        "score": {
            "overall": overall,
            "colorHarmony": harmony_pct,
            "compatibility": compatibility_pct,
            "verdict": verdict(overall),
        },
        "fitContext": "Reclined outfit analysis" if is_reclined else "Live outfit analysis",
        "recommendation": recommendation(overall, harmony_pct, compatibility_pct, "reclined" if is_reclined else "upright"),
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
