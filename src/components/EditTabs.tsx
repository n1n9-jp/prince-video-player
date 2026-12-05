import { useRef, type KeyboardEvent } from "react";

export type EditTab<T extends string> = { id: T; label: string };

type Props<T extends string> = {
  tabs: EditTab<T>[];
  value: T;
  onChange: (id: T) => void;
  /** Prefix for the tab / tabpanel element ids, so each panel can point back at its tab. */
  idPrefix: string;
  label: string;
};

export function tabId(idPrefix: string, id: string) {
  return `${idPrefix}-tab-${id}`;
}

export function panelId(idPrefix: string, id: string) {
  return `${idPrefix}-panel-${id}`;
}

export function EditTabs<T extends string>({ tabs, value, onChange, idPrefix, label }: Props<T>) {
  const refs = useRef(new Map<T, HTMLButtonElement>());

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    const target = tabs[next];
    if (!target) return;
    onChange(target.id);
    refs.current.get(target.id)?.focus();
  }

  return (
    <div className="edit-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab, index) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={(node) => {
              if (node) refs.current.set(tab.id, node);
              else refs.current.delete(tab.id);
            }}
            type="button"
            role="tab"
            id={tabId(idPrefix, tab.id)}
            className={selected ? "edit-tab on" : "edit-tab"}
            aria-selected={selected}
            aria-controls={panelId(idPrefix, tab.id)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
