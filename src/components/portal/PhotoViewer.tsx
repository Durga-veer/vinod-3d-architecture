import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export type ViewerPhoto = { url: string; caption: string | null };

/** Full-screen photo viewer: arrows / swipe-free buttons, Esc to close, focus kept inside. */
export function PhotoViewer({
  photos,
  index,
  onIndex,
  onClose,
}: {
  photos: ViewerPhoto[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const photo = photos[index];
  const go = (by: number) => onIndex((index + by + photos.length) % photos.length);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
      opener?.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!photo) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Site photo ${index + 1} of ${photos.length}`}
      onClick={onClose}
      className="modal-backdrop fixed inset-0 z-50 flex flex-col items-center justify-center bg-background/95 p-4"
    >
      <div className="flex w-full max-w-5xl items-center justify-between pb-3 text-sm text-muted-foreground">
        <span>
          {index + 1} / {photos.length}
        </span>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="rounded-full border border-border px-3 py-1 hover:border-primary"
        >
          Close ✕
        </button>
      </div>
      <figure
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[80vh] w-full max-w-5xl flex-col items-center"
      >
        <img
          src={photo.url}
          alt={photo.caption || "Site photo"}
          className="max-h-[74vh] w-auto max-w-full rounded-lg object-contain shadow-2xl"
        />
        {photo.caption && <figcaption className="mt-2 text-sm">{photo.caption}</figcaption>}
      </figure>
      {photos.length > 1 && (
        <div className="mt-4 flex gap-3" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label="Previous photo"
            className="rounded-full border border-border px-4 py-2 hover:border-primary"
          >
            ←
          </button>
          <button
            type="button"
            onClick={() => go(1)}
            aria-label="Next photo"
            className="rounded-full border border-border px-4 py-2 hover:border-primary"
          >
            →
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}
