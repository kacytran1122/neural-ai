FROM node:22-bookworm

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-pip libgl1 libglib2.0-0 \
  && rm -rf /var/lib/apt/lists/*

COPY backend/package*.json ./backend/
RUN cd backend && npm ci --omit=dev

COPY requirements.txt ./
RUN python3 -m pip install --break-system-packages --no-cache-dir -r requirements.txt
RUN python3 -c "from ultralytics import YOLO; YOLO('yolov8s.pt')"

COPY backend ./backend
COPY ml ./ml
COPY item_compatibility_gnn.pth ./

WORKDIR /app/backend

ENV PYTHON_BIN=python3

CMD ["node", "server.js"]
