import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

interface ModalProps {
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
  /** The buttons at the bottom. Without any, a × in the corner closes the window. */
  actions?: ReactNode;
}

/** A window over the page, holding one form. Escape closes it. */
export function Modal({ title, onClose, onSubmit, children, actions }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();

  // A layout effect closes the dialog before it leaves the page, which is when the browser
  // gives focus back to whatever opened it.
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog ref={dialog} className={actions ? undefined : "roomy"} aria-labelledby={heading} onCancel={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        noValidate
      >
        <h2 id={heading}>{title}</h2>
        {children}
        {actions ? (
          <div className="actions">{actions}</div>
        ) : (
          // Last, so the window opens with its first choice focused rather than this.
          <button type="button" className="close" aria-label="Close" onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <path d="M2 2l12 12M14 2L2 14" />
            </svg>
          </button>
        )}
      </form>
    </dialog>
  );
}
