import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  X,
  RefreshCw,
  Image as ImageIcon,
  ZoomIn
} from 'lucide-react';

interface WatermarkedPhotoCanvasProps {
  photoUrls: string[];
  viewerFirstName: string;
  onReload?: () => void;
  className?: string;
}

/**
 * Draws watermarked image on a canvas:
 * 1. Clamps width to max 900px while maintaining aspect ratio.
 * 2. Draws the image.
 * 3. Draws repeating diagonal watermark text: "MySoulmates.com.ng • {viewerFirstName}"
 *    in white with dark outline at about 30% opacity.
 * 4. Draws a bar along the bottom edge with the same text.
 */
function drawWatermarkOnCanvas(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement | ImageBitmap,
  viewerFirstName: string
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const maxWidth = 900;
  let targetWidth = img.width;
  let targetHeight = img.height;

  if (targetWidth > maxWidth) {
    const scale = maxWidth / targetWidth;
    targetWidth = maxWidth;
    targetHeight = Math.round(targetHeight * scale);
  }

  canvas.width = targetWidth;
  canvas.height = targetHeight;

  // Clear and draw image
  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const watermarkText = `MySoulmates.com.ng • ${viewerFirstName || 'Member'}`;

  // 1. Repeating diagonal watermark across the whole image
  ctx.save();
  ctx.globalAlpha = 0.30;
  const fontSize = Math.max(14, Math.round(targetWidth * 0.035));
  ctx.font = `bold ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(1, fontSize * 0.08);

  ctx.rotate((-25 * Math.PI) / 180);

  const textMetrics = ctx.measureText(watermarkText);
  const textWidth = textMetrics.width;
  const stepX = textWidth + 80;
  const stepY = fontSize * 3.5;

  const diag = Math.sqrt(targetWidth * targetWidth + targetHeight * targetHeight);
  const startX = -diag;
  const endX = diag * 1.5;
  const startY = -diag;
  const endY = diag * 1.5;

  for (let y = startY; y < endY; y += stepY) {
    for (let x = startX; x < endX; x += stepX) {
      ctx.strokeText(watermarkText, x, y);
      ctx.fillText(watermarkText, x, y);
    }
  }
  ctx.restore();

  // 2. Bar along the bottom edge
  ctx.save();
  const barHeight = Math.max(26, Math.round(targetHeight * 0.06));
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(0, targetHeight - barHeight, targetWidth, barHeight);

  const barFontSize = Math.max(11, Math.round(barHeight * 0.48));
  ctx.font = `600 ${barFontSize}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(watermarkText, targetWidth / 2, targetHeight - barHeight / 2);
  ctx.restore();
}

export const WatermarkedPhotoCanvas: React.FC<WatermarkedPhotoCanvasProps> = ({
  photoUrls,
  viewerFirstName,
  onReload,
  className = '',
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [loadingMap, setLoadingMap] = useState<Record<number, boolean>>({});
  const [errorMap, setErrorMap] = useState<Record<number, boolean>>({});
  const [fullScreenOpen, setFullScreenOpen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullScreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedBitmapsRef = useRef<Record<number, ImageBitmap>>({});

  // Reset active index if urls length shrinks
  useEffect(() => {
    if (activeIndex >= photoUrls.length && photoUrls.length > 0) {
      setActiveIndex(0);
    }
  }, [photoUrls.length, activeIndex]);

  // Load and render photo at activeIndex
  useEffect(() => {
    if (!photoUrls || photoUrls.length === 0) return;

    let isCancelled = false;
    const url = photoUrls[activeIndex];

    if (!url) return;

    // If already loaded in memory
    if (loadedBitmapsRef.current[activeIndex]) {
      const bitmap = loadedBitmapsRef.current[activeIndex];
      if (canvasRef.current) {
        drawWatermarkOnCanvas(canvasRef.current, bitmap, viewerFirstName);
      }
      if (fullScreenOpen && fullScreenCanvasRef.current) {
        drawWatermarkOnCanvas(fullScreenCanvasRef.current, bitmap, viewerFirstName);
      }
      return;
    }

    setLoadingMap(prev => ({ ...prev, [activeIndex]: true }));
    setErrorMap(prev => ({ ...prev, [activeIndex]: false }));

    fetch(url)
      .then(async res => {
        if (!res.ok) throw new Error('Fetch failed');
        const blob = await res.blob();
        return createImageBitmap(blob);
      })
      .then(bitmap => {
        if (isCancelled) return;
        loadedBitmapsRef.current[activeIndex] = bitmap;
        setLoadingMap(prev => ({ ...prev, [activeIndex]: false }));

        if (canvasRef.current) {
          drawWatermarkOnCanvas(canvasRef.current, bitmap, viewerFirstName);
        }
        if (fullScreenOpen && fullScreenCanvasRef.current) {
          drawWatermarkOnCanvas(fullScreenCanvasRef.current, bitmap, viewerFirstName);
        }
      })
      .catch(() => {
        if (isCancelled) return;
        setLoadingMap(prev => ({ ...prev, [activeIndex]: false }));
        setErrorMap(prev => ({ ...prev, [activeIndex]: true }));
      });

    return () => {
      isCancelled = true;
    };
  }, [activeIndex, photoUrls, viewerFirstName, fullScreenOpen]);

  // Redraw fullscreen when modal opens
  useEffect(() => {
    if (fullScreenOpen && fullScreenCanvasRef.current) {
      const bitmap = loadedBitmapsRef.current[activeIndex];
      if (bitmap) {
        drawWatermarkOnCanvas(fullScreenCanvasRef.current, bitmap, viewerFirstName);
      }
    }
  }, [fullScreenOpen, activeIndex, viewerFirstName]);

  // If candidate has no photos
  if (!photoUrls || photoUrls.length === 0) {
    return (
      <div className={`aspect-[4/3] rounded-xl bg-stone-100 border border-stone-200 flex flex-col items-center justify-center text-stone-400 gap-2 p-4 ${className}`}>
        <ImageIcon className="w-6 h-6 text-stone-300" />
        <span className="text-xs font-medium">No photo</span>
      </div>
    );
  }

  const isLoading = loadingMap[activeIndex];
  const isError = errorMap[activeIndex];

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveIndex(prev => (prev === 0 ? photoUrls.length - 1 : prev - 1));
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveIndex(prev => (prev === photoUrls.length - 1 ? 0 : prev + 1));
  };

  return (
    <div className={`relative space-y-2 ${className}`}>
      {/* Primary Display Area */}
      <div
        onClick={() => {
          if (!isLoading && !isError) {
            setFullScreenOpen(true);
          }
        }}
        className={`relative aspect-[4/3] rounded-xl overflow-hidden bg-stone-900 border border-stone-200 shadow-sm flex items-center justify-center cursor-pointer select-none group ${
          isLoading || isError ? 'cursor-default' : ''
        }`}
        style={{
          userSelect: 'none',
          WebkitTouchCallout: 'none',
        }}
      >
        {/* Loading Spinner */}
        {isLoading && (
          <div className="absolute inset-0 bg-stone-900/60 backdrop-blur-xs flex flex-col items-center justify-center text-white text-xs gap-2 z-10">
            <RefreshCw className="w-5 h-5 animate-spin text-amber-300" />
            <span className="font-mono text-[0.75rem]">Loading photo…</span>
          </div>
        )}

        {/* Error Fallback */}
        {isError && (
          <div className="absolute inset-0 bg-stone-100 flex flex-col items-center justify-center p-4 text-center gap-2 z-10 text-stone-700">
            <span className="text-xs font-semibold text-rose-900">
              Photo unavailable
            </span>
            <p className="text-[0.75rem] text-stone-500 max-w-xs">
              Link may have expired or network failed.
            </p>
            {onReload && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onReload();
                }}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-stone-900 text-white text-xs font-semibold hover:bg-rose-900 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Tap to reload</span>
              </button>
            )}
          </div>
        )}

        {/* Protected Canvas Element */}
        <canvas
          ref={canvasRef}
          draggable={false}
          onContextMenu={(e) => e.preventDefault()}
          className="w-full h-full object-cover select-none pointer-events-auto"
          style={{
            userSelect: 'none',
            WebkitTouchCallout: 'none',
            display: isError ? 'none' : 'block',
          }}
        />

        {/* Hover zoom indicator */}
        {!isLoading && !isError && (
          <div className="absolute top-2 right-2 p-2 rounded-lg bg-black/50 text-white/90 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
            <ZoomIn className="w-3.5 h-3.5" />
          </div>
        )}

        {/* Carousel Next/Prev Controls if multiple photos */}
        {photoUrls.length > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors cursor-pointer z-10"
              title="Previous photo"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors cursor-pointer z-10"
              title="Next photo"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}
      </div>

      {/* Thumbnails if multiple photos */}
      {photoUrls.length > 1 && (
        <div className="flex items-center gap-2 justify-center pt-1">
          {photoUrls.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setActiveIndex(idx)}
              className={`w-2.5 h-2.5 rounded-full transition-all cursor-pointer ${
                activeIndex === idx
                  ? 'bg-rose-900 w-5'
                  : 'bg-stone-300 hover:bg-stone-400'
              }`}
              title={`View photo ${idx + 1}`}
            />
          ))}
          <span className="text-[0.75rem] font-mono text-stone-400 ml-1">
            {activeIndex + 1}/{photoUrls.length}
          </span>
        </div>
      )}

      {/* FULL-SCREEN MODAL VIEWER */}
      {fullScreenOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between p-4 sm:p-6 backdrop-blur-sm select-none"
          onClick={() => setFullScreenOpen(false)}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            userSelect: 'none',
            WebkitTouchCallout: 'none',
          }}
        >
          {/* Top Bar with counter & close */}
          <div className="flex items-center justify-between text-white max-w-4xl mx-auto w-full">
            <span className="text-xs font-mono text-stone-300">
              Photo {activeIndex + 1} of {photoUrls.length}
            </span>
            <button
              type="button"
              onClick={() => setFullScreenOpen(false)}
              className="p-2 rounded-xl bg-stone-800/80 hover:bg-stone-700 text-white transition-colors cursor-pointer"
              title="Close viewer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Canvas in Center */}
          <div
            className="flex-1 flex items-center justify-center max-w-4xl max-h-[80svh] mx-auto w-full relative"
            onClick={(e) => e.stopPropagation()}
          >
            <canvas
              ref={fullScreenCanvasRef}
              draggable={false}
              onContextMenu={(e) => e.preventDefault()}
              className="max-w-full max-h-[75svh] object-contain rounded-xl shadow-2xl select-none"
              style={{
                userSelect: 'none',
                WebkitTouchCallout: 'none',
              }}
            />

            {photoUrls.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={handlePrev}
                  className="absolute left-2 sm:-left-12 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-stone-800/80 hover:bg-stone-700 text-white flex items-center justify-center transition-colors cursor-pointer"
                  title="Previous photo"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  className="absolute right-2 sm:-right-12 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-stone-800/80 hover:bg-stone-700 text-white flex items-center justify-center transition-colors cursor-pointer"
                  title="Next photo"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              </>
            )}
          </div>

          {/* Bottom Notice */}
          <div className="text-center text-[0.75rem] text-stone-400 max-w-md mx-auto">
            Protected view • Watermarked for confidential member review only
          </div>
        </div>
      )}
    </div>
  );
};
