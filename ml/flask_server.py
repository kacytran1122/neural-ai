import os
import sys
from pathlib import Path

ML_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(ML_DIR))

from analyze_outfit_light import analyze, load_yolo_model, yolo_available
from flask import Flask, jsonify, request

app = Flask(__name__)


@app.route("/health")
def health():
    from pose_regions import _POSE_LOAD_FAILED
    return jsonify({
        "status": "ok",
        "ultralytics": yolo_available() and not _POSE_LOAD_FAILED,
    })


@app.route("/analyze", methods=["POST"])
def analyze_route():
    data = request.get_json(silent=True) or {}
    image_path = data.get("imagePath", "")

    if not image_path or not Path(image_path).exists():
        return jsonify({"error": "Invalid or missing imagePath"}), 400

    try:
        return jsonify(analyze(image_path))
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


if __name__ == "__main__":
    print("Loading ML models...", flush=True)
    load_yolo_model()
    try:
        from pose_regions import load_pose_model
        pose_model = load_pose_model()
        if pose_model is None:
            print("[WARN] Pose model failed to load — body-part boxes will be unavailable", flush=True)
        else:
            print("[OK] Pose model loaded", flush=True)
    except Exception as e:
        print(f"[ERROR] Pose model import failed: {e}", flush=True)
    try:
        from clothing_classifier import load_clip_model
        clip_model, _ = load_clip_model()
        if clip_model is None:
            print("[WARN] CLIP model unavailable — clothing type classification disabled", flush=True)
        else:
            print("[OK] CLIP clothing classifier loaded", flush=True)
    except Exception as e:
        print(f"[WARN] CLIP not available: {e}", flush=True)
    print("Models ready.", flush=True)
    port = int(os.environ.get("ML_PORT", "5001"))
    try:
        from waitress import serve
        print(f"Starting production WSGI server on 127.0.0.1:{port}", flush=True)
        serve(app, host="127.0.0.1", port=port, threads=4)
    except ImportError:
        print(f"[WARN] waitress not installed — falling back to Flask dev server on port {port}", flush=True)
        app.run(host="127.0.0.1", port=port, threaded=True)
