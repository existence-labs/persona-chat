import { type ReactNode, useEffect, useRef, useState } from "react";
import type { ModelOption } from "../shared/types";

export function Avatar({ name, hue }: { name: string; hue: number | null }) {
  const letters = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0])
    .join("");
  return (
    <span
      className={hue === null ? "avatar human" : "avatar"}
      style={{ "--hue": hue ?? 0 } as React.CSSProperties}
      aria-hidden
    >
      {letters.toUpperCase()}
    </span>
  );
}

export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button type="button" className="plain" onClick={onClose}>
          Cancel
        </button>
      </header>
      {children}
    </dialog>
  );
}

/** A form that shows why saving failed, and can't be sent twice at once. */
export function Form({
  action,
  submit,
  children,
  extra,
}: {
  action: () => Promise<void>;
  submit: string;
  children: ReactNode;
  extra?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await action();
        } catch (e) {
          setError((e as Error).message);
          setBusy(false);
        }
      }}
    >
      {children}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <footer>
        {extra}
        <button type="submit" className="primary" disabled={busy}>
          {submit}
        </button>
      </footer>
    </form>
  );
}

/** Asks for a second press before doing something that can't be undone. */
export function DeleteButton({
  onDelete,
  confirm,
}: {
  onDelete: () => Promise<void>;
  confirm: string;
}) {
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState("");
  return (
    <button
      type="button"
      className="plain danger"
      onBlur={() => setAsked(false)}
      onClick={() =>
        asked
          ? onDelete().catch((e: Error) => setError(e.message))
          : setAsked(true)
      }
    >
      {error || (asked ? confirm : "Delete")}
    </button>
  );
}

const OTHER = "other";

export function ModelPicker({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ModelOption[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [other, setOther] = useState(
    value !== "" && !options.some((o) => o.id === value),
  );
  return (
    <>
      <label>
        {label}
        <select
          value={other ? OTHER : value}
          onChange={(e) => {
            setOther(e.target.value === OTHER);
            if (e.target.value !== OTHER) onChange(e.target.value);
          }}
        >
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
          <option value={OTHER}>Another model…</option>
        </select>
      </label>
      {other && (
        <label>
          Model name
          <input
            required
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="provider:model"
            autoCapitalize="off"
            spellCheck={false}
          />
        </label>
      )}
    </>
  );
}
