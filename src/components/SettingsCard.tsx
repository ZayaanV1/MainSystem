import type { ReactNode } from 'react';
import '../styles/settings.css';

/**
 * The pieces every Settings page is built from (11 Dec 2026): a titled group,
 * a card of rows inside it, and each row saying what it is with its control
 * on the right. They replace stacks of chip rows under small kickers, which
 * read as one long switch menu.
 */

export function OptionGroup({ title, aside, children, bare = false }: { title: string; aside?: ReactNode; children: ReactNode; bare?: boolean }) {
  return (
    <section className="set-group">
      <div className="set-group-head">
        <h2 className="kicker">{title}</h2>
        {aside && <span className="type-note text-text-low">{aside}</span>}
      </div>
      {bare ? children : <div className="mat set-card">{children}</div>}
    </section>
  );
}

/** A row with a control beside it: a segmented switch, a button, a value. On a phone a wide control drops below. */
export function OptionRow({ label, note, children }: { label: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="set-row">
      <span className="set-row-text">
        <span className="set-row-label">{label}</span>
        {note && <span className="type-note text-text-low">{note}</span>}
      </span>
      {children}
    </div>
  );
}

/** A row that is an on/off switch. The whole row is the label, so the whole row is the tap target. */
export function SwitchRow({
  label,
  note,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  note?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="set-row" data-disabled={disabled || undefined}>
      <span className="set-row-text">
        <span className="set-row-label">{label}</span>
        {note && <span className="type-note text-text-low">{note}</span>}
      </span>
      <input type="checkbox" className="settings-switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** Choices made by looking: a drawn preview over a name and a line. */
export function PictureCards<T extends string>({
  label,
  options,
  value,
  onChange,
  wide = false,
}: {
  label: string;
  options: readonly { value: T; name: string; line?: string; art: ReactNode }[];
  value: T | null;
  onChange: (v: T) => void;
  wide?: boolean;
}) {
  return (
    <div className="pick-grid" data-wide={wide || undefined} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className="pick-card" onClick={() => onChange(o.value)}>
          <span aria-hidden className="pick-art">
            {o.art}
          </span>
          <span className="pick-name">{o.name}</span>
          {o.line && <span className="type-note text-text-low">{o.line}</span>}
        </button>
      ))}
    </div>
  );
}
