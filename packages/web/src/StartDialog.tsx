import { Modal } from "./Modal.tsx";

interface StartDialogProps {
  onClose: () => void;
  onImport: () => void;
  onPaste: () => void;
  onWrite: () => void;
}

/** The first step of a new recipe: where it's coming from. */
export function StartDialog({ onClose, onImport, onPaste, onWrite }: StartDialogProps) {
  return (
    <Modal title="Add a new recipe:" onClose={onClose} onSubmit={() => {}}>
      <div className="tiles">
        <button type="button" onClick={onImport}>
          <svg {...icon}>
            <path d="M12 16a5 5 0 0 0 7.1 0l4-4A5 5 0 0 0 16 4.9l-2 2" />
            <path d="M16 12a5 5 0 0 0-7.1 0l-4 4a5 5 0 0 0 7.1 7.1l2-2" />
          </svg>
          Import from link
        </button>
        <button type="button" onClick={onPaste}>
          <svg {...icon}>
            <path d="M10 5.5H7.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-15a2 2 0 0 0-2-2H18" />
            <rect x="10" y="3.5" width="8" height="4" rx="1" />
            <path d="M10 13h8M10 17h8M10 21h4" />
          </svg>
          Paste a recipe
        </button>
        <button type="button" onClick={onWrite}>
          <svg {...icon}>
            <path d="M5 23l1.3-5.3L19 5a2.83 2.83 0 0 1 4 4L10.3 21.7z" />
            <path d="M16.5 7.5l4 4" />
          </svg>
          Write your own
        </button>
      </div>
    </Modal>
  );
}

const icon = {
  width: 28,
  height: 28,
  viewBox: "0 0 28 28",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.25,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;
