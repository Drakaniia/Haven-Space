import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button } from '../../../shared/ui/Button';
import { Modal } from '../../../shared/ui/Modal';

export const CROP_FRAME_SIZE = 256;
export const OUTPUT_AVATAR_SIZE = 512;

export interface CropOffset {
  x: number;
  y: number;
}

export interface ImageDimensions {
  width: number;
  height: number;
}

/**
 * Clamp pan offset so the image always covers the entire crop frame at the current zoom.
 */
export function clampCropOffset(
  offset: CropOffset,
  image: ImageDimensions,
  frameSize: number,
  zoom: number
): CropOffset {
  if (image.width <= 0 || image.height <= 0 || frameSize <= 0) {
    return { x: 0, y: 0 };
  }
  const baseScale = Math.max(frameSize / image.width, frameSize / image.height);
  const scale = baseScale * zoom;
  const maxX = Math.max(0, (image.width * scale - frameSize) / 2);
  const maxY = Math.max(0, (image.height * scale - frameSize) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, offset.x)) || 0,
    y: Math.min(maxY, Math.max(-maxY, offset.y)) || 0,
  };
}

/**
 * Map the visible square crop frame back to source image pixel coordinates.
 */
export function computeCropRect(
  image: ImageDimensions,
  frameSize: number,
  zoom: number,
  offset: CropOffset
): { sx: number; sy: number; sWidth: number; sHeight: number } {
  const baseScale = Math.max(frameSize / image.width, frameSize / image.height);
  const scale = baseScale * zoom;
  const clamped = clampCropOffset(offset, image, frameSize, zoom);
  const sWidth = frameSize / scale;
  const sHeight = frameSize / scale;
  const sx = (image.width - sWidth) / 2 - clamped.x / scale;
  const sy = (image.height - sHeight) / 2 - clamped.y / scale;
  return {
    sx: Math.max(0, Math.min(image.width - sWidth, sx)),
    sy: Math.max(0, Math.min(image.height - sHeight, sy)),
    sWidth,
    sHeight,
  };
}

function avatarFileName(originalName: string): string {
  const stem = originalName.replace(/\.[^.]+$/, '') || 'avatar';
  return `${stem}.jpg`;
}

async function renderCroppedAvatar(
  image: HTMLImageElement,
  frameSize: number,
  zoom: number,
  offset: CropOffset,
  originalName: string
): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = OUTPUT_AVATAR_SIZE;
  canvas.height = OUTPUT_AVATAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not prepare the image editor.');
  }

  const { sx, sy, sWidth, sHeight } = computeCropRect(
    { width: image.naturalWidth, height: image.naturalHeight },
    frameSize,
    zoom,
    offset
  );

  // Fill with white so transparent PNG/WebP sources do not turn black as JPEG.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, OUTPUT_AVATAR_SIZE, OUTPUT_AVATAR_SIZE);
  ctx.drawImage(image, sx, sy, sWidth, sHeight, 0, 0, OUTPUT_AVATAR_SIZE, OUTPUT_AVATAR_SIZE);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      result => {
        if (result) resolve(result);
        else reject(new Error('Could not export the cropped image.'));
      },
      'image/jpeg',
      0.9
    );
  });

  return new File([blob], avatarFileName(originalName), { type: 'image/jpeg' });
}

export function AvatarCropModal({
  file,
  isUploading = false,
  onCancel,
  onConfirm,
}: {
  file: File | null;
  isUploading?: boolean;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState<ImageDimensions | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<CropOffset>({ x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const imageRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      setDimensions(null);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      setError(null);
      return;
    }

    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setDimensions(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setError(null);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const busy = isUploading || isExporting;

  const baseScale = dimensions
    ? Math.max(CROP_FRAME_SIZE / dimensions.width, CROP_FRAME_SIZE / dimensions.height)
    : 1;
  const displayScale = baseScale * zoom;
  const clampedOffset = dimensions
    ? clampCropOffset(offset, dimensions, CROP_FRAME_SIZE, zoom)
    : { x: 0, y: 0 };

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dimensions || busy) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: clampedOffset.x,
      originY: clampedOffset.y,
    };
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !dimensions) return;
    const next = clampCropOffset(
      {
        x: drag.originX + (event.clientX - drag.startX),
        y: drag.originY + (event.clientY - drag.startY),
      },
      dimensions,
      CROP_FRAME_SIZE,
      zoom
    );
    setOffset(next);
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
    }
  }

  function handleZoomChange(nextZoom: number) {
    setZoom(nextZoom);
    if (dimensions) {
      setOffset(current => clampCropOffset(current, dimensions, CROP_FRAME_SIZE, nextZoom));
    }
  }

  function handleReset() {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }

  async function handleConfirm() {
    if (!file || !imageRef.current || !dimensions || busy) return;
    setError(null);
    setIsExporting(true);
    try {
      const cropped = await renderCroppedAvatar(
        imageRef.current,
        CROP_FRAME_SIZE,
        zoom,
        clampedOffset,
        file.name
      );
      onConfirm(cropped);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not crop the image.');
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <Modal open={Boolean(file)} title="Adjust profile photo" onClose={onCancel} size="md">
      <div className="flex flex-col gap-5">
        <p className="text-sm text-gray-ink">
          Drag the image to reposition it and use the slider to zoom before uploading.
        </p>

        <div className="flex justify-center rounded-xl bg-subtle p-6">
          <div
            data-testid="avatar-crop-frame"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            style={{ width: CROP_FRAME_SIZE, height: CROP_FRAME_SIZE }}
            className={`relative touch-none select-none overflow-hidden rounded-full bg-surface ring-2 ring-border-strong ${
              busy ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
            }`}
          >
            {previewUrl ? (
              <img
                ref={imageRef}
                src={previewUrl}
                alt="Profile photo preview"
                draggable={false}
                onLoad={event => {
                  const img = event.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setDimensions({ width: img.naturalWidth, height: img.naturalHeight });
                    setOffset({ x: 0, y: 0 });
                  }
                }}
                onError={() => setError('Could not load that image. Please choose another file.')}
                style={
                  dimensions
                    ? {
                        width: dimensions.width * displayScale,
                        height: dimensions.height * displayScale,
                        transform: `translate(-50%, -50%) translate(${clampedOffset.x}px, ${clampedOffset.y}px)`,
                      }
                    : undefined
                }
                className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
              />
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="avatar-crop-zoom" className="text-sm font-medium text-ink">
            Zoom
          </label>
          <input
            id="avatar-crop-zoom"
            type="range"
            min={1}
            max={3}
            step={0.01}
            value={zoom}
            disabled={!dimensions || busy}
            onChange={event => handleZoomChange(Number(event.target.value))}
            className="h-2 flex-1 cursor-pointer accent-primary disabled:cursor-not-allowed"
          />
          <span className="w-11 text-right text-xs tabular-nums text-gray-ink">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!dimensions || busy || (zoom === 1 && clampedOffset.x === 0 && clampedOffset.y === 0)}
            onClick={handleReset}
          >
            Reset
          </Button>
        </div>

        {error ? <p className="text-sm text-error-ink">{error}</p> : null}

        <div className="flex items-center justify-end gap-2 border-t border-border/70 pt-4">
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={!dimensions || busy || Boolean(error)}
          >
            {isUploading ? 'Uploading…' : isExporting ? 'Preparing…' : 'Save photo'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
