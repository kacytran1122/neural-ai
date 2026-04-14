"use client";

import { useRef, useState, useEffect } from "react";
import { Camera, Upload, Sparkles } from "lucide-react";

export default function Home() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [img, setImg] = useState<string | null>(null);
  const [camOn, setCamOn] = useState(false);

  const [score, setScore] = useState<number | null>(null);
  const [rec, setRec] = useState("");
  const [loading, setLoading] = useState(false);

  const [box, setBox] = useState({
    x: 80,
    y: 140,
    w: 200,
    h: 260,
  });

  const [drag, setDrag] = useState(false);
  const [resize, setResize] = useState(false);

  const start = useRef({ x: 0, y: 0, box });

  useEffect(() => {
    return () => stopCam();
  }, []);

  // Camera
  const startCam = async () => {
    const s = await navigator.mediaDevices.getUserMedia({ video: true });
    if (videoRef.current) videoRef.current.srcObject = s;
    setCamOn(true);
    setImg(null);
  };

  const stopCam = () => {
    const s = videoRef.current?.srcObject as MediaStream | null;
    if (s) s.getTracks().forEach((t) => t.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamOn(false);
  };

  const capture = () => {
    const v = videoRef.current;
    if (!v) return;

    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;

    const ctx = c.getContext("2d");
    ctx?.drawImage(v, 0, 0);

    setImg(c.toDataURL());
    stopCam();
  };

  // Upload
  const upload = (e: any) => {
    const f = e.target.files[0];
    if (!f) return;
    setImg(URL.createObjectURL(f));
    stopCam();
  };

  // Submit
  const submit = async () => {
    setLoading(true);
    setScore(null);
    setRec("");

    await new Promise((r) => setTimeout(r, 1200));

    setScore(90);
    setRec(
      "Great color harmony and clean structure. Consider adding contrast or a standout accessory to elevate the outfit further."
    );

    setLoading(false);
  };

  // Drag + Resize
  const down = (e: any) => {
    if (e.target.dataset.resize) setResize(true);
    else setDrag(true);

    start.current = {
      x: e.clientX,
      y: e.clientY,
      box: { ...box },
    };
  };

  const move = (e: any) => {
    if (!drag && !resize) return;

    const dx = e.clientX - start.current.x;
    const dy = e.clientY - start.current.y;

    if (drag) {
      setBox((b) => ({
        ...b,
        x: start.current.box.x + dx,
        y: start.current.box.y + dy,
      }));
    }

    if (resize) {
      setBox((b) => ({
        ...b,
        w: Math.max(120, start.current.box.w + dx),
        h: Math.max(160, start.current.box.h + dy),
      }));
    }
  };

  const up = () => {
    setDrag(false);
    setResize(false);
  };

  return (
    <main
      className="h-screen w-screen bg-gray-100 relative overflow-hidden"
      onMouseMove={move}
      onMouseUp={up}
    >
      {/* Camera */}
      {camOn && (
        <video
          ref={videoRef}
          autoPlay
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}

      {/* Image */}
      {img && (
        <img
          src={img}
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}

      {/* Empty State */}
      {!camOn && !img && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-black">
          <Camera size={48} />
          <p className="mt-4 text-lg">Scan your outfit</p>
        </div>
      )}

      {/* Brighter overlay */}
      <div className="absolute inset-0 bg-black/30 pointer-events-none" />

      {/* Scan Frame */}
      {(camOn || img) && (
        <div
          onMouseDown={down}
          className="absolute border-2 border-white rounded-xl cursor-move z-10"
          style={{
            left: box.x,
            top: box.y,
            width: box.w,
            height: box.h,
            boxShadow: "0 0 0 9999px rgba(0,0,0,0.4)",
          }}
        >
          <div
            data-resize
            className="absolute bottom-1 right-1 w-4 h-4 bg-white cursor-se-resize"
          />
        </div>
      )}

      {/* Top Controls */}
      <div className="absolute top-4 left-4 right-4 flex justify-between z-20">
        <button
          onClick={startCam}
          className="bg-white/30 text-black px-4 py-2 rounded-full"
        >
          Camera
        </button>

        <button
          onClick={() => fileRef.current?.click()}
          className="bg-white/30 text-black px-4 py-2 rounded-full"
        >
          Upload
        </button>

        <input
          ref={fileRef}
          type="file"
          onChange={upload}
          className="hidden"
        />
      </div>

      {/* Capture Button */}
      {camOn && (
        <div className="absolute bottom-32 left-0 right-0 flex justify-center z-20">
          <button className="w-16 h-16 rounded-full bg-white" onClick={capture} />
        </div>
      )}

      {/* ✅ Submit Button (FIXED) */}
      <div className="absolute bottom-24 left-0 right-0 flex justify-center z-30">
        <button
          onClick={submit}
          disabled={!img || loading}
          className="bg-blue-500 text-white px-6 py-3 rounded-full disabled:bg-gray-400 flex items-center gap-2"
        >
          <Sparkles size={18} />
          {loading ? "Processing..." : "Submit"}
        </button>
      </div>

      {/* Result Panel */}
      <div className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl p-6 z-20 text-black">
        <p className="text-sm text-gray-500">Score</p>
        <h2 className="text-3xl font-bold">
          {score !== null ? `${score}/100` : "--"}
        </h2>

        <div className="mt-4">
          <p className="text-sm text-gray-500">Recommendation</p>
          <p className="text-sm mt-1">
            {rec || "Submit an image to receive feedback."}
          </p>
        </div>
      </div>
    </main>
  );
}