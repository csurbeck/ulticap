import type { Photo } from "@ulticap/core";
import { useState } from "react";
import { Modal } from "./Modal.tsx";

interface PhotoDialogProps {
  /** Leave out to add a photo. */
  photo?: Photo | undefined;
  onClose: () => void;
  onSave: (photo: Photo) => void;
  onDelete?: (() => void) | undefined;
}

/** Photos are web addresses for now; uploading needs file storage. */
export function PhotoDialog({ photo, onClose, onSave, onDelete }: PhotoDialogProps) {
  const [image, setImage] = useState(photo?.image ?? "");
  const [label, setLabel] = useState(photo?.label ?? "");
  const [alt, setAlt] = useState(photo?.alt ?? "");
  const [error, setError] = useState("");

  function save() {
    if (!/^https?:\/\/\S+$/i.test(image.trim())) return setError("Add a web address starting with https://");
    onSave({ id: photo?.id ?? crypto.randomUUID(), image: image.trim(), label: label.trim() || null, alt: alt.trim() });
    onClose();
  }

  return (
    <Modal
      title={photo ? "Edit photo" : "Add a photo"}
      onClose={onClose}
      onSubmit={save}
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
          <button className="primary">Save</button>
        </>
      }
    >
      <label className="field">
        Web address
        <input
          autoFocus
          type="url"
          placeholder="https://"
          value={image}
          onChange={(e) => {
            setImage(e.target.value);
            setError("");
          }}
          aria-invalid={!!error}
          aria-describedby="photo-error"
        />
      </label>
      <p id="photo-error" role="alert" className="error">
        {error}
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
