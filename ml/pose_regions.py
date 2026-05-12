"""
Pose-based clothing region extraction using YOLOv8-Pose.

Instead of fixed percentage crops (top=15-52%, bottom=58-82%), this module
runs a lightweight pose model and uses the detected shoulder/hip/ankle
keypoints to compute exact crop boundaries that follow the person's body.

Integration: imported lazily by analyze_outfit_light.item_regions().
If the pose model is unavailable the caller silently falls back to heuristics.
"""

import math
import os
import numpy as np

_POSE_MODEL       = None
_POSE_LOAD_FAILED = False
POSE_MODEL_NAME   = os.getenv("YOLO_POSE_MODEL", "yolov8n-pose.pt")

# COCO 17-keypoint indices
_L_SHOULDER, _R_SHOULDER = 5, 6
_L_HIP,      _R_HIP      = 11, 12
_L_KNEE,     _R_KNEE     = 13, 14
_L_ANKLE,    _R_ANKLE    = 15, 16
_KP_CONF_THRESH = 0.30   # minimum keypoint confidence to treat as visible


def load_pose_model():
    global _POSE_MODEL, _POSE_LOAD_FAILED
    if _POSE_MODEL is not None:
        return _POSE_MODEL
    if _POSE_LOAD_FAILED:
        return None
    try:
        from ultralytics import YOLO
        _POSE_MODEL = YOLO(POSE_MODEL_NAME)
        return _POSE_MODEL
    except Exception:
        _POSE_LOAD_FAILED = True
        return None


# ── Helpers ──────────────────────────────────────────────────────────────────

def _visible(kps: np.ndarray, idx: int) -> bool:
    return float(kps[idx, 2]) > _KP_CONF_THRESH


def _axis_values(kps: np.ndarray, indices: list, axis: int) -> list:
    """Return coordinate values along `axis` for all visible keypoints."""
    return [float(kps[i, axis]) for i in indices if _visible(kps, i)]


# ── Public API ────────────────────────────────────────────────────────────────

def extract_keypoints(image, person_box: list):
    """Run YOLO-Pose on *image* and return the (17, 3) keypoint array for
    the detection that best overlaps *person_box* = [x1, y1, x2, y2].

    Returns a numpy array of shape (17, 3) with columns [x, y, conf] in
    absolute image pixel coords, or None if no suitable detection is found.
    """
    model = load_pose_model()
    if model is None:
        return None

    try:
        results = model.predict(image, imgsz=640, conf=0.25, verbose=False)
    except Exception:
        return None

    px1, py1, px2, py2 = person_box
    p_area = max((px2 - px1) * (py2 - py1), 1e-6)
    best_kps, best_iou = None, 0.0

    for result in results:
        if result.keypoints is None or result.boxes is None:
            continue
        kps_batch  = result.keypoints.data.cpu().numpy()   # (N, 17, 3)
        boxes_xyxy = result.boxes.xyxy.cpu().numpy()       # (N, 4)

        for kps, (bx1, by1, bx2, by2) in zip(kps_batch, boxes_xyxy):
            ix1 = max(px1, bx1);  iy1 = max(py1, by1)
            ix2 = min(px2, bx2);  iy2 = min(py2, by2)
            if ix2 <= ix1 or iy2 <= iy1:
                continue
            inter = (ix2 - ix1) * (iy2 - iy1)
            union = p_area + (bx2 - bx1) * (by2 - by1) - inter
            iou   = inter / max(union, 1e-6)
            if iou > best_iou:
                best_iou, best_kps = iou, kps

    return best_kps if best_iou > 0.25 else None


def bounds_from_keypoints(kps: np.ndarray, person_box: list):
    """Convert visible body keypoints into (top_bounds, bottom_bounds).

    Each bound is a 4-tuple (x1n, y1n, x2n, y2n) expressed as fractions
    of the person-crop dimensions, matching the format expected by
    analyze_outfit_light.item_regions().

    Returns (None, None) when keypoints are too sparse to be reliable.
    """
    px1, py1, px2, py2 = person_box
    pw = px2 - px1
    ph = py2 - py1
    if pw < 1 or ph < 1:
        return None, None

    def yn(abs_y: float) -> float:
        return (abs_y - py1) / ph

    def xn(abs_x: float) -> float:
        return (abs_x - px1) / pw

    # ── Vertical anchor points ────────────────────────────────────────────
    shoulder_ys = _axis_values(kps, [_L_SHOULDER, _R_SHOULDER], 1)
    hip_ys      = _axis_values(kps, [_L_HIP,      _R_HIP],      1)

    if not shoulder_ys or not hip_ys:
        return None, None   # can't split without both landmarks

    shoulder_y = float(np.mean(shoulder_ys))
    hip_y      = float(np.mean(hip_ys))
    torso_h    = hip_y - shoulder_y

    if torso_h <= 0:
        return None, None   # upside-down / degenerate detection

    # ── Horizontal bounds from shoulder width ─────────────────────────────
    shoulder_xs = _axis_values(kps, [_L_SHOULDER, _R_SHOULDER], 0)
    if len(shoulder_xs) == 2:
        sw_l  = min(shoulder_xs)
        sw_r  = max(shoulder_xs)
        sw    = sw_r - sw_l
        # Expand slightly beyond shoulder tips so we don't clip sleeves
        l_abs = sw_l - sw * 0.12
        r_abs = sw_r + sw * 0.12
    else:
        # Only one shoulder visible — use 28-72% of person-box width
        l_abs = px1 + pw * 0.28
        r_abs = px1 + pw * 0.72

    l_abs = max(l_abs, px1)
    r_abs = min(r_abs, px2)
    lx    = max(0.0, xn(l_abs))
    rx    = min(1.0, xn(r_abs))

    # ── Bottom boundary from lowest visible lower-body keypoint ──────────
    lower_ys = _axis_values(kps, [_L_KNEE, _R_KNEE, _L_ANKLE, _R_ANKLE], 1)
    if lower_ys:
        # Add a small fraction of the remaining space below the lowest KP
        bottom_abs = max(lower_ys) + (py2 - max(lower_ys)) * 0.20
        bottom_abs = min(bottom_abs, py2)
    else:
        bottom_abs = py2   # ankles not visible — go to the person-box bottom

    # ── Region bounds ─────────────────────────────────────────────────────
    # Top:    slightly above shoulders → just past the hip line
    top_y1 = max(0.0, yn(shoulder_y - torso_h * 0.15))
    top_y2 = min(1.0, yn(hip_y      + torso_h * 0.08))

    # Bottom: just above hip (small gap) → bottom boundary
    gap    = torso_h * 0.04
    bot_y1 = max(0.0, yn(hip_y - gap))
    bot_y2 = min(1.0, yn(bottom_abs))

    # ── Sanity check — reject if regions are too thin ─────────────────────
    if (top_y2 - top_y1) < 0.05 or (bot_y2 - bot_y1) < 0.05 or (rx - lx) < 0.10:
        return None, None

    return (lx, top_y1, rx, top_y2), (lx, bot_y1, rx, bot_y2)


# ═══════════════════════════════════════════════════════════════════════════════
# Per-body-part bounding boxes
# ═══════════════════════════════════════════════════════════════════════════════

def _seg_box(p1, p2, half_w):
    """AABB of a fattened line segment p1→p2 with the given half-width."""
    x1, y1 = p1;  x2, y2 = p2
    dx = x2 - x1; dy = y2 - y1
    length = max(math.hypot(dx, dy), 1e-6)
    nx = -dy / length;  ny = dx / length          # perpendicular unit vector
    corners = [
        (x1 + half_w * nx, y1 + half_w * ny),
        (x1 - half_w * nx, y1 - half_w * ny),
        (x2 + half_w * nx, y2 + half_w * ny),
        (x2 - half_w * nx, y2 - half_w * ny),
    ]
    return (min(c[0] for c in corners), min(c[1] for c in corners),
            max(c[0] for c in corners), max(c[1] for c in corners))


def _pt_box(p, r):
    """Square box centred on p with half-size r."""
    x, y = p
    return (x - r, y - r, x + r, y + r)


def _grp_box(pts, pad):
    """AABB of a set of points expanded by pad on every side."""
    xs = [p[0] for p in pts];  ys = [p[1] for p in pts]
    return (min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad)


def _clamp_box(box, iw, ih):
    x1, y1, x2, y2 = box
    x1 = max(0.0, x1);  y1 = max(0.0, y1)
    x2 = min(float(iw), x2);  y2 = min(float(ih), y2)
    return (x1, y1, x2, y2) if x2 > x1 and y2 > y1 else None


# Body-part definitions.
# Each row: (label, kp_indices, box_type, ui_color, extract_clothing_color)
#   box_type "segment" → fattened segment between first and last visible kp
#   box_type "group"   → AABB of all visible kps
#   box_type "point"   → padded square around the single kp
_PART_DEFS = [
    ("head",           [0, 1, 2, 3, 4], "group",   "#a78bfa", False),
    ("left_shoulder",  [5, 7],          "segment", "#38bdf8", True ),
    ("right_shoulder", [6, 8],          "segment", "#38bdf8", True ),
    ("left_forearm",   [7, 9],          "segment", "#60a5fa", True ),
    ("right_forearm",  [8, 10],         "segment", "#60a5fa", True ),
    ("left_hand",      [9],             "point",   "#93c5fd", False),
    ("right_hand",     [10],            "point",   "#93c5fd", False),
    ("torso",          [5, 6, 11, 12],  "group",   "#f97316", True ),
    ("left_thigh",     [11, 13],        "segment", "#fb923c", True ),
    ("right_thigh",    [12, 14],        "segment", "#fb923c", True ),
    ("left_shin",      [13, 15],        "segment", "#fdba74", True ),
    ("right_shin",     [14, 16],        "segment", "#fdba74", True ),
    ("left_foot",      [15],            "point",   "#fef3c7", True ),
    ("right_foot",     [16],            "point",   "#fef3c7", True ),
]


def body_part_boxes(kps: np.ndarray, person_box: list, image,
                    dominant_color_fn=None) -> list:
    """Return one detection dict per visible body segment.

    Args:
        kps:               (17, 3) array [x, y, conf] in image pixel coords.
        person_box:        [x1, y1, x2, y2] from estimate_person_box.
        image:             PIL Image (full frame) for colour extraction.
        dominant_color_fn: callable(pil_crop) → np.uint8[3]; set None to skip.

    Returns a list of dicts with the same shape as analyze()'s detections.
    """
    iw, ih = image.size
    px1, py1, px2, py2 = person_box
    pw = px2 - px1

    # Body-proportional widths derived from shoulder span
    sh_xs   = _axis_values(kps, [_L_SHOULDER, _R_SHOULDER], 0)
    sh_span = abs(sh_xs[1] - sh_xs[0]) if len(sh_xs) == 2 else pw * 0.30
    arm_w   = sh_span * 0.22
    leg_w   = sh_span * 0.30
    pt_r    = sh_span * 0.20
    grp_pad = sh_span * 0.14

    width_for = {
        "left_shoulder":  arm_w,
        "right_shoulder": arm_w,
        "left_forearm":   arm_w * 0.84,
        "right_forearm":  arm_w * 0.84,
        "left_thigh":     leg_w,
        "right_thigh":    leg_w,
        "left_shin":      leg_w * 0.80,
        "right_shin":     leg_w * 0.80,
    }

    detections = []
    for label, kp_ids, box_type, color, want_color in _PART_DEFS:
        vis = [(float(kps[i, 0]), float(kps[i, 1]), float(kps[i, 2]))
               for i in kp_ids if _visible(kps, i)]

        if not vis:
            continue
        if box_type == "segment" and len(vis) < 2:
            continue
        if box_type == "group" and len(vis) < 2:
            box_type = "point"         # degrade gracefully

        if box_type == "segment":
            raw = _seg_box((vis[0][0], vis[0][1]),
                           (vis[-1][0], vis[-1][1]),
                           width_for.get(label, arm_w))
        elif box_type == "point":
            raw = _pt_box((vis[0][0], vis[0][1]), pt_r)
        else:
            raw = _grp_box([(v[0], v[1]) for v in vis], grp_pad)

        clamped = _clamp_box(raw, iw, ih)
        if clamped is None:
            continue

        bx1, by1, bx2, by2 = clamped
        conf = float(np.mean([v[2] for v in vis]))

        det = {
            "label":      label,
            "confidence": round(conf, 2),
            "x": bx1, "y": by1,
            "w": bx2 - bx1, "h": by2 - by1,
            "color": color,
        }

        if want_color and dominant_color_fn is not None:
            try:
                region = image.crop((int(bx1), int(by1), int(bx2), int(by2)))
                dom    = dominant_color_fn(region)
                det["clothingColor"] = "#{:02x}{:02x}{:02x}".format(
                    int(dom[0]), int(dom[1]), int(dom[2]))
            except Exception:
                pass

        detections.append(det)

    return detections
