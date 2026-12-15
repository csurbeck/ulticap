import { useEffect, useRef, type HTMLAttributes, type KeyboardEvent, type ReactNode } from "react";

export interface MenuAction {
  name: string;
  disabled?: boolean;
  run: () => void;
}

interface MenuButtonProps {
  /** The button's name for screen readers. */
  label: string;
  icon: ReactNode;
  actions: MenuAction[];
  open: boolean;
  setOpen: (open: boolean) => void;
  buttonProps?: HTMLAttributes<HTMLButtonElement>;
  /** Lets a row's grip ignore the click that ends a drag. */
  isClick?: (detail: number) => boolean;
}

/** An icon button that opens a short menu. */
export function MenuButton({ label, icon, actions, open, setOpen, buttonProps, isClick }: MenuButtonProps) {
  const wrapper = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const items = () => [...wrapper.current!.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)")];

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function onMenuKey(e: KeyboardEvent) {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => {
      e.preventDefault();
      all[(index + all.length) % all.length]?.focus();
    };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(-1);
    else if (e.key === "Escape" || e.key === "Tab") {
      // From the handle, Tab then carries on to the next control.
      if (e.key === "Escape") e.preventDefault();
      button.current?.focus();
      setOpen(false);
    }
  }

  return (
    <div className="tools" ref={wrapper}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        {...buttonProps}
        onClick={(e) => (isClick?.(e.detail) ?? true) && setOpen(!open)}
      >
        {icon}
      </button>
      {open && (
        <div role="menu" aria-label={label} onKeyDown={onMenuKey}>
          {actions.map((action) => (
            <button
              key={action.name}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={action.disabled}
              onClick={() => {
                setOpen(false);
                // A dialog opened by the action gives focus back here when it closes.
                button.current?.focus();
                action.run();
              }}
            >
              {action.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
