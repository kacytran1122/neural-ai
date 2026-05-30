import os
import sys
from pathlib import Path

ML_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(ML_DIR))

from analyze_outfit_light import analyze, load_yolo_model
from flask import Flask, jsonify, request

app = Flask(__name__)


@app.route("/health")
def health():
    return jsonify({"status": "ok"})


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
        load_pose_model()
    except Exception:
        pass
    print("Models ready.", flush=True)
    port = int(os.environ.get("ML_PORT", "5001"))
    app.run(host="127.0.0.1", port=port, threaded=True)
