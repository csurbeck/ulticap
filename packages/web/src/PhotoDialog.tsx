import type { Photo } from "@ulticap/core";
import { useEffect, useRef, useState } from "react";
import { Modal } from "./Modal.tsx";
import { isUpload, preparePhoto, storePhoto, usePhotoSrc } from "./photos.ts";

interface PhotoDialogProps {
  /** Leave out to add a photo. */
  photo?: Photo | undefined;
  onClose: () => void;
  onSave: (photo: Photo) => void;
  onDelete?: (() => void) | undefined;
}

/** Adds or changes a photo, from this device or from a web address. */
export function PhotoDialog({ photo, onClose, onSave, onDelete }: PhotoDialogProps) {
  const [address, setAddress] = useState(photo && !isUpload(photo.image) ? photo.image : "");
  const [byAddress, setByAddress] = useState(false);
  const [chosen, setChosen] = useState<{ blob: Blob; url: string } | null>(null);
  const [label, setLabel] = useState(photo?.label ?? "");
  const [alt, setAlt] = useState(photo?.alt ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dropping, setDropping] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const open = useRef(true);
  const latestChoice = useRef(0);
  const savedSrc = usePhotoSrc(photo?.image ?? "");
  const preview = chosen?.url ?? (photo ? savedSrc : null);

  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  useEffect(() => () => void (chosen && URL.revokeObjectURL(chosen.url)), [chosen]);

  async function choose(file: File | undefined) {
    if (!file) return;
    const choice = ++latestChoice.current;
    setError("");
    setBusy(true);
    try {
      const blob = await preparePhoto(file);
      if (!open.current || choice !== latestChoice.current) return;
      setChosen({ blob, url: URL.createObjectURL(blob) });
      setByAddress(false);
    } catch {
      if (choice === latestChoice.current) setError("This file couldn’t be read as a photo. Try a JPEG or PNG.");
    }
    if (choice === latestChoice.current) setBusy(false);
  }

  // A photo can be dropped anywhere. Without this, missing the box would open the file in place of the app.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDropping(true);
    };
    const leave = (e: DragEvent) => e.relatedTarget === null && setDropping(false);
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDropping(false);
      void choose(e.dataTransfer!.files[0]);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  async function save() {
    if (busy) return;
    let image = photo?.image;
    if (byAddress) {
      image = address.trim();
      if (!/^https?:\/\/\S+$/i.test(image)) return setError("Add a web address starting with https://");
    } else if (chosen) {
      setBusy(true);
      try {
        image = await storePhoto(chosen.blob);
      } catch {
        setBusy(false);
        return setError("This photo couldn’t be saved. The browser’s storage may be full or turned off.");
      }
      if (!open.current) return;
    }
    if (!image) return setError("Choose a photo first.");
    onSave({ id: photo?.id ?? crypto.randomUUID(), image, label: label.trim() || null, alt: alt.trim() });
    onClose();
  }

  const pick = () => fileInput.current!.click();

  return (
    <Modal
      title={photo ? "Edit photo" : "Add a photo"}
      onClose={onClose}
      onSubmit={() => void save()}
      actions={
        <>
          {onDelete && (
            <button
              type="button"
              className="delete"
              onClick={() => {
                onDelete();
                onClose();
              }}
            >
              Delete photo
            </button>
          )}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            Save
          </button>
        </>
      }
    >
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = ""; // So the same file can be chosen again.
        }}
      />
      {byAddress ? (
        <label className="field">
          Web address
          <input
            autoFocus
            type="url"
            placeholder="https://"
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setError("");
            }}
            aria-invalid={!!error}
            aria-describedby="photo-error"
          />
        </label>
      ) : preview ? (
        <img className={dropping ? "photo-preview dropping" : "photo-preview"} src={preview} alt="" referrerPolicy="no-referrer" />
      ) : (
        <button
          type="button"
          autoFocus
          className={dropping ? "photo-drop dropping" : "photo-drop"}
          onClick={pick}
          aria-describedby="photo-error"
        >
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3.5" y="5" width="21" height="18" rx="2" />
            <circle cx="10" cy="11.5" r="2" />
            <path d="M4 20.5l6-5 4 3.5 5-5.5 5.5 5.5" />
          </svg>
          {busy ? "Getting it ready…" : "Choose a photo"}
          <small>or drop one here</small>
        </button>
      )}
      <p id="photo-error" role="alert" className="error">
        {error}
      </p>
      <p className="text-buttons">
        {(byAddress || preview) && (
          // Takes over the focus when the box it replaces goes away.
          <button type="button" autoFocus={!byAddress} onClick={pick}>
            {busy ? "Getting it ready…" : byAddress ? "Choose a photo instead" : "Choose a different photo"}
          </button>
        )}
        {!byAddress && (
          <button
            type="button"
            onClick={() => {
              setByAddress(true);
              setError("");
            }}
          >
            Use a web address
          </button>
        )}
      </p>
      <label className="field">
        Caption
        <input value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label className="field">
        What it shows, for people who can’t see it
        <input value={alt} onChange={(e) => setAlt(e.target.value)} />
      </label>
    </Modal>
  );
}
