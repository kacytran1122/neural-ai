FROM node:22-bookworm

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-pip libgl1 libglib2.0-0 \
  && rm -rf /var/lib/apt/lists/*

COPY backend/package*.json ./backend/
RUN cd backend && npm ci --omit=dev

COPY requirements.txt ./
# Install CPU-only PyTorch before the rest so pip doesn't pull in the large CUDA build
RUN python3 -m pip install --break-system-packages --no-cache-dir \
    torch torchvision --index-url https://download.pytorch.org/whl/cpu
RUN python3 -m pip install --break-system-packages --no-cache-dir \
    numpy pillow ultralytics flask openai-clip
RUN python3 -c "from ultralytics import YOLO; YOLO('yolov8s.pt')" || echo "Model pre-download skipped; will download at runtime"
RUN python3 -c "import clip; clip.load('ViT-B/32', device='cpu')" || echo "CLIP pre-download skipped; will download at runtime"

COPY backend ./backend
COPY ml ./ml

WORKDIR /app/backend

EXPOSE 10000
ENV PYTHON_BIN=python3

CMD ["node", "server.js"]
