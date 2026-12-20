import React, { useCallback, useEffect, useRef, useState } from "react";

export default function CameraQrScanner({ active, onDetected, onStop }) {
  const videoRef = useRef(null);
  const trackRef = useRef(null);
  const [facingMode, setFacingMode] = useState("environment");
  const [cameraError, setCameraError] = useState("");
  const [detectorSupported, setDetectorSupported] = useState(true);
  const [paused, setPaused] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [lastScannedBanner, setLastScannedBanner] = useState("");

  const pausedRef = useRef(false);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const handleDetected = useCallback(
    (rawValue) => {
      setLastScannedBanner(rawValue);
      if (typeof onDetected === "function") {
        onDetected(rawValue);
      }
    },
    [onDetected]
  );

  useEffect(() => {
    if (!active) {
      setPaused(false);
      setTorchOn(false);
      setTorchSupported(false);
      setLastScannedBanner("");
      return;
    }

    let cancelled = false;
    let stream = null;
    let rafId = null;
    let lastScanned = "";
    let lastScannedAt = 0;

    async function startCamera() {
      setCameraError("");
      setTorchSupported(false);
      setTorchOn(false);
      trackRef.current = null;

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
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const videoTrack = stream.getVideoTracks()[0] || null;
        trackRef.current = videoTrack;
        if (videoTrack && typeof videoTrack.getCapabilities === "function") {
          try {
            const caps = videoTrack.getCapabilities();
            setTorchSupported(Boolean(caps?.torch));
          } catch {
            setTorchSupported(false);
          }
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const detector = new DetectorClass({ formats: ["qr_code"] });

        const scanTick = async () => {
          if (cancelled) return;
          const video = videoRef.current;
          if (!pausedRef.current && video && video.readyState >= 2) {
            try {
              const codes = await detector.detect(video);
              if (Array.isArray(codes) && codes.length > 0) {
                const rawValue = (codes[0].rawValue || "").trim();
                const now = Date.now();
                if (rawValue && (rawValue !== lastScanned || now - lastScannedAt > 2500)) {
                  lastScanned = rawValue;
                  lastScannedAt = now;
                  handleDetected(rawValue);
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
      trackRef.current = null;
    };
  }, [active, facingMode, handleDetected]);

  useEffect(() => {
    if (!lastScannedBanner) return;
    const timer = window.setTimeout(() => setLastScannedBanner(""), 3000);
    return () => window.clearTimeout(timer);
  }, [lastScannedBanner]);

  async function handleToggleTorch() {
    const track = trackRef.current;
    if (!track || typeof track.applyConstraints !== "function") return;
    const nextTorch = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: nextTorch }] });
      setTorchOn(nextTorch);
    } catch {
      setTorchOn(false);
    }
  }

  if (!active) return null;

  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-950 p-3.5 sm:p-4 space-y-3 text-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <span className="block text-xs sm:text-sm font-semibold text-emerald-100">
            {detectorSupported
              ? paused
                ? "Scanner paused"
                : `Point ${facingMode === "environment" ? "back" : "front"} camera at member QR code`
              : "Camera Scanner"}
          </span>
          {lastScannedBanner && (
            <span className="inline-block text-[11px] font-medium text-emerald-300">
              Last scanned: {lastScannedBanner}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {torchSupported && (
            <button
              type="button"
              onClick={handleToggleTorch}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                torchOn
                  ? "bg-amber-400 text-emerald-950 border-amber-300"
                  : "bg-white/10 hover:bg-white/20 text-white border-white/15"
              }`}
            >
              {torchOn ? "Flash On" : "Flash"}
            </button>
          )}
          <button
            type="button"
            onClick={() => setPaused((prev) => !prev)}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium border border-white/15"
          >
            {paused ? "Resume Scan" : "Pause Scan"}
          </button>
          <button
            type="button"
            onClick={() =>
              setFacingMode((prev) => (prev === "environment" ? "user" : "environment"))
            }
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium"
          >
            {facingMode === "environment" ? "Front Camera" : "Back Camera"}
          </button>
          <button
            type="button"
            onClick={onStop}
            className="px-3 py-1.5 rounded-lg bg-rose-600/85 hover:bg-rose-600 text-xs font-medium"
          >
            Stop Camera
          </button>
        </div>
      </div>

      {cameraError ? (
        <p className="text-xs sm:text-sm text-amber-200 bg-amber-950/70 border border-amber-500/40 rounded-xl p-4">
          {cameraError}
        </p>
      ) : (
        <div className="relative overflow-hidden rounded-xl bg-black w-full min-h-[340px] sm:min-h-[440px] lg:min-h-[520px] max-h-[72vh] flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full min-h-[340px] sm:min-h-[440px] lg:min-h-[520px] object-cover ${
              facingMode === "user" ? "-scale-x-100" : ""
            }`}
          />

          {/* Scan Reticle Overlay */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 sm:p-10">
            <div className="relative w-56 h-56 sm:w-72 sm:h-72 rounded-2xl border border-emerald-300/40 shadow-[0_0_0_9999px_rgba(2,44,34,0.32)]">
              <span className="absolute -top-0.5 -left-0.5 w-7 h-7 border-t-4 border-l-4 border-emerald-400 rounded-tl-xl" />
              <span className="absolute -top-0.5 -right-0.5 w-7 h-7 border-t-4 border-r-4 border-emerald-400 rounded-tr-xl" />
              <span className="absolute -bottom-0.5 -left-0.5 w-7 h-7 border-b-4 border-l-4 border-emerald-400 rounded-bl-xl" />
              <span className="absolute -bottom-0.5 -right-0.5 w-7 h-7 border-b-4 border-r-4 border-emerald-400 rounded-br-xl" />
              {!paused && (
                <div className="absolute inset-x-3 top-1/2 h-0.5 bg-emerald-400/80 shadow-[0_0_12px_rgba(52,211,153,0.9)]" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}