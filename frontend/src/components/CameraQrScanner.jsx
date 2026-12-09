import React, { useEffect, useRef, useState } from "react";

export default function CameraQrScanner({ active, onDetected, onStop }) {
  const videoRef = useRef(null);
  const [facingMode, setFacingMode] = useState("environment");
  const [cameraError, setCameraError] = useState("");
  const [detectorSupported, setDetectorSupported] = useState(true);

  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    let stream = null;
    let rafId = null;
    let lastScanned = "";
    let lastScannedAt = 0;

    async function startCamera() {
      setCameraError("");
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError("Camera access is not supported on this browser or requires HTTPS.");
        return;
      }

      const DetectorClass =
        typeof window !== "undefined" && "BarcodeDetector" in window
          ? window.BarcodeDetector
          : null;
      if (!DetectorClass) {
        setDetectorSupported(false);
        setCameraError(
          "Live barcode detection isn't supported in this browser. Paste or scan into the code box below."
        );
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const detector = new DetectorClass({ formats: ["qr_code"] });

        const scanTick = async () => {
          if (cancelled) return;
          const video = videoRef.current;
          if (video && video.readyState >= 2) {
            try {
              const codes = await detector.detect(video);
              if (Array.isArray(codes) && codes.length > 0) {
                const rawValue = (codes[0].rawValue || "").trim();
                const now = Date.now();
                if (rawValue && (rawValue !== lastScanned || now - lastScannedAt > 2500)) {
                  lastScanned = rawValue;
                  lastScannedAt = now;
                  onDetected(rawValue);
                }
              }
            } catch {
              // ignore transient frame read errors
            }
          }
          rafId = requestAnimationFrame(scanTick);
        };

        rafId = requestAnimationFrame(scanTick);
      } catch (err) {
        setCameraError(err?.message || "Could not access camera. Please allow camera permission.");
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [active, facingMode, onDetected]);

  if (!active) return null;

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-950/95 p-3 space-y-2.5 text-white">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-emerald-200">
          {detectorSupported
            ? `Point ${facingMode === "environment" ? "back" : "front"} camera at member QR code...`
            : "Camera Scanner"}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setFacingMode((prev) => (prev === "environment" ? "user" : "environment"))
            }
            className="px-2.5 py-1 rounded bg-emerald-600/80 hover:bg-emerald-600 text-xs font-medium"
          >
            {facingMode === "environment" ? "Switch to Front Camera" : "Switch to Back Camera"}
          </button>
          <button
            type="button"
            onClick={onStop}
            className="px-2.5 py-1 rounded bg-white/15 hover:bg-white/25 text-xs font-medium"
          >
            Stop Camera
          </button>
        </div>
      </div>

      {cameraError ? (
        <p className="text-xs text-amber-200 bg-amber-950/60 border border-amber-500/40 rounded-lg p-2.5">
          {cameraError}
        </p>
      ) : (
        <div className="relative overflow-hidden rounded-lg bg-black aspect-video max-h-64 mx-auto w-full flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full object-cover ${
              facingMode === "user" ? "-scale-x-100" : ""
            }`}
          />
          <div className="pointer-events-none absolute inset-6 border-2 border-emerald-400/80 rounded-lg" />
        </div>
      )}
    </div>
  );
}