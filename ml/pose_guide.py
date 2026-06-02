"""
Pose quality analysis for outfit scanning guidance.

Analyzes YOLOv8-Pose keypoints and gives real-time suggestions
so users can position themselves optimally before scoring starts —
similar to Huawei's pose recommendation camera feature.
"""

import numpy as np

_NOSE                    = 0
_L_SHOULDER, _R_SHOULDER = 5, 6
_L_ELBOW,    _R_ELBOW    = 7, 8
_L_WRIST,    _R_WRIST    = 9, 10
_L_HIP,      _R_HIP      = 11, 12
_L_KNEE,     _R_KNEE     = 13, 14
_L_ANKLE,    _R_ANKLE    = 15, 16

_KP_CONF     = 0.30
_KP_CONF_LOW = 0.15


def _vis(kps: np.ndarray, idx: int, thresh: float = _KP_CONF) -> bool:
    return float(kps[idx, 2]) > thresh


def analyze_pose(kps, person_box: list, image_size: tuple) -> dict:
    """
    Analyze pose keypoints and return real-time pose guidance.

    Args:
        kps:         (17, 3) array [x, y, conf] or None if pose model unavailable.
        person_box:  [x1, y1, x2, y2] person detection box.
        image_size:  (width, height) of the full frame.

    Returns:
        {
            quality:     int   0-100 overall pose quality
            suggestions: list  up to 2 actionable hints (empty when pose is good)
            ready:       bool  True when pose is good enough for scanning
        }
    """
    if kps is None:
        return {
            "quality": 0,
            "suggestions": ["Stand facing the camera"],
            "ready": False,
        }

    iw, ih = image_size
    px1, py1, px2, py2 = person_box
    pw = max(px2 - px1, 1)
    ph = max(py2 - py1, 1)

    deductions: list[tuple[int, str]] = []

    # ── 1. Facing forward ────────────────────────────────────────────────────
    l_sh = _vis(kps, _L_SHOULDER)
    r_sh = _vis(kps, _R_SHOULDER)

    if not (l_sh and r_sh):
        deductions.append((30, "Face the camera directly"))
    else:
        sh_lx = float(kps[_L_SHOULDER, 0])
        sh_rx = float(kps[_R_SHOULDER, 0])
        sh_ly = float(kps[_L_SHOULDER, 1])
        sh_ry = float(kps[_R_SHOULDER, 1])
        sh_span = abs(sh_rx - sh_lx)

        if sh_span < pw * 0.18:
            # Shoulder span is too narrow — profile or angled view
            deductions.append((25, "Turn to face the camera"))
        elif abs(sh_ly - sh_ry) > ph * 0.08:
            deductions.append((15, "Keep your shoulders level"))

    # ── 2. Arms not blocking the outfit ──────────────────────────────────────
    if l_sh and r_sh:
        sh_lx = float(kps[_L_SHOULDER, 0])
        sh_rx = float(kps[_R_SHOULDER, 0])
        sh_span = abs(sh_rx - sh_lx)
        torso_cx = (sh_lx + sh_rx) / 2.0

        arms_blocking = False
        for wr_idx, el_idx, sh_idx in [
            (_L_WRIST, _L_ELBOW, _L_SHOULDER),
            (_R_WRIST, _R_ELBOW, _R_SHOULDER),
        ]:
            if _vis(kps, wr_idx, _KP_CONF_LOW):
                arm_x = float(kps[wr_idx, 0])
                arm_y = float(kps[wr_idx, 1])
                sh_y  = float(kps[sh_idx, 1])
                # Wrist is in front of torso when it's close to centre AND below shoulder
                if abs(arm_x - torso_cx) < sh_span * 0.35 and arm_y > sh_y:
                    arms_blocking = True
                    break
            elif _vis(kps, el_idx, _KP_CONF_LOW):
                arm_x = float(kps[el_idx, 0])
                if abs(arm_x - torso_cx) < sh_span * 0.28:
                    arms_blocking = True
                    break

        if arms_blocking:
            deductions.append((20, "Let your arms hang naturally at your sides"))

    # ── 3. Full body visible ──────────────────────────────────────────────────
    ankle_vis = _vis(kps, _L_ANKLE) or _vis(kps, _R_ANKLE)
    knee_vis  = _vis(kps, _L_KNEE)  or _vis(kps, _R_KNEE)

    if not ankle_vis:
        if not knee_vis:
            deductions.append((30, "Step back to show your full outfit"))
        else:
            deductions.append((15, "Step back slightly to show full legs"))

    # ── 4. Person centered (not clipped at sides) ────────────────────────────
    if px1 < iw * 0.06 or px2 > iw * 0.94:
        deductions.append((10, "Center yourself in frame"))

    # ── Final score & hints ──────────────────────────────────────────────────
    total_deduction = sum(d for d, _ in deductions)
    quality = max(0, 100 - total_deduction)

    deductions.sort(key=lambda x: x[0], reverse=True)
    suggestions = [msg for _, msg in deductions[:2]]

    ready = quality >= 75 and not suggestions

    return {
        "quality": quality,
        "suggestions": suggestions,
        "ready": ready,
    }
