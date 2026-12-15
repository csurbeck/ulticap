import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

interface ModalProps {
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
  /** The buttons at the bottom. */
  actions: ReactNode;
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
    <dialog ref={dialog} aria-labelledby={heading} onCancel={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        noValidate
      >
        <h2 id={heading}>{title}</h2>
        {children}
        <div className="actions">{actions}</div>
      </form>
    </dialog>
  );
}
