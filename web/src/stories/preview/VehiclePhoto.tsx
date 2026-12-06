// Clips Funded › a vehicle's picture: its own outside photo, neatly cropped (docs/CONTRACTS.md §68, ADR-128). The crop
// is data (a box of 0..1 on the photo the design model saw, and that photo's width/height), never a new file. A plain
// <img>, never a canvas: the moving cartoon stays the only drawing in videos. Shown only on the cast cards (Characters,
// Vehicles), the top of a vehicle's page and its finished design job; never in CastPreview, CarPreview, the cast
// pickers, Series or the chat (web/test/storiesVehiclePhotoGuard.test.ts).
// It crops only when the box and the aspect are there and the photo, once loaded, has that aspect (within 4%): a phone
// photo whose rotation tag the model's copy and the browser read differently would otherwise be cut wrong, so then
// (and with no box) the whole photo shows, fitted inside, never cut. No object-view-box (WebKit has none).
// The crop is an SVG whose viewBox is the box (the photo drawn as an <image> in it): it cuts natively, so nothing
// overflows its frame (a moved, oversized <img> would leave scrollable overflow behind, even with overflow hidden).
// The photo's size is measured off-screen (an Image object, cached photos included); the whole photo is a plain <img>.
import "../styles/sd-vphoto.css";
import { useEffect, useState, type CSSProperties } from "react";
import type { PhotoPicture } from "../api/types.ts";

/** How far the loaded photo's shape may be from the stored aspect before the crop is dropped (4%). */
export const ASPECT_SLACK = 0.04;

type Box = NonNullable<PhotoPicture["box"]>;

const unit = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;

/** A box that can be drawn: inside the photo and not empty. */
export function goodBox(b: PhotoPicture["box"] | undefined): b is Box {
  return !!b && unit(b.x) && unit(b.y) && unit(b.w) && unit(b.h) && b.w > 0 && b.h > 0 && b.x + b.w <= 1.001 && b.y + b.h <= 1.001;
}

/** Whether the photo is cropped: a good box, an aspect, and (once loaded) a photo of that shape. */
export function cropsTo(picture: Pick<PhotoPicture, "box" | "aspect">, natural: { w: number; h: number } | null): boolean {
  const { box, aspect } = picture;
  if (!goodBox(box) || typeof aspect !== "number" || !(aspect > 0)) return false;
  if (!natural) return true; // not loaded yet: framed as the stored aspect says, checked again on load
  if (!(natural.w > 0 && natural.h > 0)) return false;
  return Math.abs(aspect - natural.w / natural.h) / aspect <= ASPECT_SLACK;
}

/** Where the frame and the photo go: the frame's shape and width, and (cropped) the photo's shape and the viewBox on it. */
export function photoLayout(picture: Pick<PhotoPicture, "box" | "aspect">, natural: { w: number; h: number } | null, size: number | undefined, tall: number) {
  const crop = cropsTo(picture, natural);
  const box = picture.box;
  // The photo's own shape: measured once loaded, the stored aspect before that, a plain 4:3 when neither is known.
  const ratio = natural && natural.w > 0 && natural.h > 0 ? natural.w / natural.h : picture.aspect && picture.aspect > 0 ? picture.aspect : 4 / 3;
  const cut = crop && goodBox(box) ? box : null;
  const frame = cut ? (cut.w * ratio) / cut.h : ratio;
  // At most `size` wide and `size` (or `tall`) high: a wide frame fills the width, a tall one the height.
  const width = Math.round(Math.min(size ?? Number.POSITIVE_INFINITY, (size ?? tall) * frame) * 100) / 100;
  // Cropped: the photo is drawn `ratio` wide and 1 high, and the viewBox is the box on it.
  const view = cut ? { ratio, x: cut.x * ratio, y: cut.y, w: cut.w * ratio, h: cut.h } : null;
  return { crop: !!cut, frame, width, view };
}

/**
 * A vehicle's photo picture. With `size`, it fits inside a square of that many px, centred (the cards); without, it is
 * as wide as its place, at most `tall` px high (the vehicle's page and its job page).
 */
export function VehiclePhoto({ picture, name, size, tall = 280 }: { picture: PhotoPicture; name: string; size?: number; tall?: number }) {
  // Measured per photo, keyed on its asset (the url is re-signed on every read of the same file): another pick is
  // measured again, a fresh signature of the same photo is not.
  const [seen, setSeen] = useState<{ assetId: string; w: number; h: number } | null>(null);
  const natural = seen && seen.assetId === picture.assetId ? seen : null;
  const { assetId, url } = picture;
  const boxed = goodBox(picture.box);
  // A boxed photo is measured off-screen before (and while) it is drawn cropped; a whole one by its own <img>.
  useEffect(() => {
    if (!boxed) return;
    let live = true;
    const probe = new Image();
    probe.onload = () => {
      if (live) setSeen({ assetId, w: probe.naturalWidth, h: probe.naturalHeight });
    };
    probe.src = url;
    return () => {
      live = false;
      probe.onload = null;
    };
  }, [assetId, url, boxed]);
  const { crop, frame, width, view } = photoLayout(picture, natural, size, tall);
  const frameStyle: CSSProperties = { aspectRatio: String(frame), width: `min(100%, ${width}px)` };
  const label = `${name}, photo`;
  return (
    <span className={size ? "st-vphoto st-vphoto--fit" : "st-vphoto"} style={size ? { width: size, height: size } : undefined}>
      <span className="st-vphoto__frame" data-crop={crop ? "on" : "off"} style={frameStyle}>
        {view ? (
          <svg className="st-vphoto__img st-vphoto__img--crop" role="img" aria-label={label} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} preserveAspectRatio="xMidYMid meet">
            <image href={url} x={0} y={0} width={view.ratio} height={1} preserveAspectRatio="none" />
          </svg>
        ) : (
          <img
            className="st-vphoto__img"
            src={url}
            alt={label}
            decoding="async"
            draggable={false}
            onLoad={(e) => setSeen({ assetId, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          />
        )}
      </span>
    </span>
  );
}
