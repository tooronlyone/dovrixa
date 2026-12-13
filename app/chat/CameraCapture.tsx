'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, X } from 'lucide-react';

export default function CameraCapture({ onCapture, onClose }: { onCapture: (file: File) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('environment');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    async function start() {
      try {
        const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1600 } }, audio: false });
        if (cancelled) { media.getTracks().forEach(t => t.stop()); return; }
        stream.current = media;
        if (video.current) { video.current.srcObject = media; await video.current.play(); }
        setReady(true);
      } catch { if (!cancelled) setError('Camera could not open. Allow camera permission in your browser or Android app settings.'); }
    }
    void start();
    return () => { cancelled = true; stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; };
  }, [facing]);
  function capture() {
    const source = video.current;
    if (!source?.videoWidth) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1600 / source.videoWidth);
    canvas.width = source.videoWidth * scale; canvas.height = source.videoHeight * scale;
    canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (blob) onCapture(new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' }));
      onClose();
    }, 'image/jpeg', .85);
  }
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Take photo"><div className="modal camera-modal">
    <div className="modal-head"><h2>Take a photo</h2><button className="modal-close" onClick={onClose} aria-label="Close camera"><X /></button></div>
    <video ref={video} autoPlay playsInline muted className="camera-preview" />
    {error && <p role="alert">{error}</p>}
    <div className="tool-row"><button type="button" className="secondary-button" onClick={() => { setReady(false); setError(''); setFacing(facing === 'user' ? 'environment' : 'user'); }}><RefreshCw size={18} /> Switch camera</button><button type="button" className="primary-button" disabled={!ready} onClick={capture}><Camera size={18} /> Capture</button></div>
  </div></div>;
}

export async function profilePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/") && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      reject(new Error("Choose a valid JPG, PNG, or WebP photo under 20 MB."));
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      reject(new Error("Photo exceeds 20 MB limit."));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Photo could not be prepared."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Could not decode image file."));
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = 256;
          canvas.height = 256;
          const size = Math.min(img.width, img.height);
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(reader.result as string);
            return;
          }
          ctx.drawImage(
            img,
            (img.width - size) / 2,
            (img.height - size) / 2,
            size,
            size,
            0,
            0,
            256,
            256
          );
          resolve(canvas.toDataURL("image/jpeg", 0.88));
        } catch {
          resolve(reader.result as string);
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
