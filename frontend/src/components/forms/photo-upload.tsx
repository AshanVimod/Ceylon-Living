"use client";

import Image from "next/image";
import { useId, useRef, useState } from "react";
import { UPLOAD_LIMITS } from "@/lib/config";
import { photoUrl } from "@/lib/photos";
import type { UploadPurpose } from "@/lib/types";
import { uploadPhotoAction } from "@/services/photo-actions";

const LONGEST_SIDE = 1600;
const MAX_BYTES = 900_000;

/** Redraws a photo as a JPEG small enough to send. This also drops hidden details such as where it was taken. */
async function toSmallJpeg(file: File): Promise<Blob | null> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  let side = Math.min(LONGEST_SIDE, Math.max(bitmap.width, bitmap.height));
  for (; side >= UPLOAD_LIMITS.minSide; side = Math.round(side * 0.7)) {
    const scale = side / Math.max(bitmap.width, bitmap.height);
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "#fff"; // JPEG has no transparency
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (blob && blob.size <= MAX_BYTES) return blob;
  }
  return null;
}

interface PhotoUploadProps {
  purpose: UploadPurpose;
  /** The photo id, or "" for an empty place. */
  value: string;
  onChange: (id: string) => void;
  /** Names the place for screen readers, for example "Photo 2" or "Logo". */
  label: string;
  /** When set, a hidden input carries the id in plain form posts. */
  name?: string;
  invalid?: boolean;
  /** Wide places (a shop banner) show a wider preview. */
  wide?: boolean;
}

/** Chooses and sends one photo. The form around it only sends the photo's id. */
export function PhotoUpload({ purpose, value, onChange, label, name, invalid, wide }: PhotoUploadProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const statusId = useId();

  async function send(file: File): Promise<{ photoId?: string; problem?: string }> {
    if (!(UPLOAD_LIMITS.types as readonly string[]).includes(file.type))
      return { problem: "Choose a JPEG, PNG or WebP photo." };
    if (file.size > UPLOAD_LIMITS.maxBytes) return { problem: "Choose a photo under 8 MB." };
    const photo = await toSmallJpeg(file);
    if (!photo) return { problem: "That photo can’t be used. Try another one." };
    const form = new FormData();
    form.set("purpose", purpose);
    form.set("photo", photo, "photo.jpg");
    const answer = await uploadPhotoAction(form);
    return "photoId" in answer && answer.photoId
      ? { photoId: answer.photoId }
      : { problem: answer.message ?? "The photo couldn’t be added." };
  }

  async function upload(file: File) {
    setBusy(true);
    setFailed(false);
    setMessage("Adding the photo…");
    const { photoId, problem } = await send(file).catch(() => ({
      photoId: undefined,
      problem: "The photo couldn’t be added. Try again.",
    }));
    setBusy(false);
    setFailed(!photoId);
    setMessage(problem ?? "Photo ready.");
    if (photoId) onChange(photoId);
  }

  return (
    <div className="flex items-center gap-3">
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <div
        className={`relative shrink-0 overflow-hidden rounded-md border bg-sage ${wide ? "h-16 w-32" : "size-16"} ${
          invalid || failed ? "border-lacquer" : "border-line"
        }`}
      >
        {value ? (
          <Image
            src={photoUrl(value)}
            alt=""
            fill
            sizes={wide ? "128px" : "64px"}
            className={`object-cover ${busy ? "opacity-60" : ""}`}
          />
        ) : null}
      </div>
      <div className="min-w-0">
        <input
          ref={input}
          type="file"
          accept={UPLOAD_LIMITS.types.join(",")}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void upload(file);
          }}
        />
        <button
          type="button"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-ink/25 px-4 text-sm font-semibold hover:border-ink"
          disabled={busy}
          aria-describedby={statusId}
          onClick={() => input.current?.click()}
        >
          {value ? `Replace ${label.toLowerCase()}` : `Choose ${label.toLowerCase()}`}
        </button>
        <p id={statusId} aria-live="polite" className={`mt-1 text-sm ${failed ? "text-lacquer" : "text-ink-soft"}`}>
          {message || "JPEG, PNG or WebP, up to 8 MB."}
        </p>
      </div>
    </div>
  );
}
