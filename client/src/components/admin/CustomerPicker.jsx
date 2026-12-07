import { useEffect, useId, useRef, useState } from "react";

import { listCustomers, searchCustomers } from "../../services/adminMailLogService";

// One customer picker for both Communication History tabs (A2 UI follow-up,
// owner-approved 2026-12-07).
//   - Click (or tab into) the empty box: a scrollable list of ALL customers,
//     recently emailed first, then A-Z (GET /api/admin/customer-search?recent=1),
//     under the hint "Type 2+ letters of a name or email to search".
//   - One letter typed: that list stays. Two or more: the existing search by
//     name or email (up to 8 suggestions).
//   - Mouse, or ArrowDown/ArrowUp + Enter, picks one; Escape or a click
//     elsewhere closes the list; clicking the box opens it again.
//   - Searching..., "No customers yet" / "No customer found" and "Could not
//     search customers" states. Once chosen the box turns into a chip with a
//     "Clear customer" button.
// Only id, name and email ever reach the browser.
//
// Controlled by the page: `value` is the chosen customer ({ id, name, email })
// or null. Optional `text` / `onTextChange` keep the typed words in the
// parent, which the Email Log tab uses as a free-text filter for addresses
// that are not registered customers (guests, the owner's own copies).

const DEBOUNCE_MS = 300;
const MIN_LETTERS = 2;
const CUSTOMER_PICKER_HINT ="Type 2+ letters of a name or email to search";

const inputClass =
  "border border-slate-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 w-full";

function CustomerPicker({ id, label = "Customer", value, onSelect, onClear, text, onTextChange, placeholder }) {
  const [typed, setTyped] = useState("");
  const query = text !== undefined ? text : typed;
  const setQuery = text !== undefined ? onTextChange : setTyped;

  const [status, setStatus] = useState("idle"); // idle | loading | ok | empty | error
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const boxRef = useRef(null);
  const listId = useId();

  const trimmed = query.trim();
  const searching = trimmed.length >= MIN_LETTERS;

  useEffect(() => {
    if (value || (!searching && !open)) {
      setStatus("idle");
      setItems([]);
      return undefined;
    }
    let cancelled = false;
    setStatus("loading");

    const show = (data) => {
      if (cancelled) return;
      if (!data.success) {
        setItems([]);
        setStatus("error");
        return;
      }
      const found = data.items || [];
      setItems(found);
      setActive(-1);
      setStatus(found.length ? "ok" : "empty");
    };

    // Two or more letters: search (after a short wait). Otherwise the box was
    // opened with nothing (or one letter) typed: the list of customers.
    if (searching) {
      const timer = setTimeout(() => searchCustomers(trimmed).then(show), DEBOUNCE_MS);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }
    listCustomers().then(show);
    return () => {
      cancelled = true;
    };
  }, [searching ? trimmed : "", value, searching, open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Clicking anywhere outside the picker closes the list.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      if (boxRef.current && !boxRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const choose = (customer) => {
    setOpen(false);
    setItems([]);
    setStatus("idle");
    onSelect(customer);
  };

  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (event.key === "ArrowDown" && !open) {
      event.preventDefault();
      setOpen(true);
      return;
    }
    if (status !== "ok" || !open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((current) => Math.min(items.length - 1, current + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current) => Math.max(0, current - 1));
    } else if (event.key === "Enter" && active >= 0) {
      event.preventDefault();
      choose(items[active]);
    }
  };

  if (value) {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-slate-600">{label}</span>
        <div
          data-testid="selected-customer"
          className="flex items-center justify-between gap-2 border border-blue-200 bg-blue-50 rounded-lg px-3 py-1.5 text-sm text-slate-800"
        >
          <span className="truncate">
            <strong>{value.name}</strong> · {value.email}
          </span>
          <button
            type="button"
            aria-label="Clear customer"
            onClick={onClear}
            className="text-slate-500 hover:text-slate-800 text-lg leading-none"
          >
            ×
          </button>
        </div>
      </div>
    );
  }

  const showList = open && status !== "idle";

  return (
    <div className="flex flex-col gap-1 relative" ref={boxRef}>
      <label htmlFor={id} className="text-xs font-semibold text-slate-600">
        {label}
      </label>
      <input
        id={id}
        className={inputClass}
        placeholder={placeholder}
        value={query}
        role="combobox"
        aria-expanded={showList && status === "ok"}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {showList && (
        <div className="absolute top-full left-0 right-0 z-10 mt-1 bg-white border border-slate-200 rounded-lg shadow text-sm">
          {status === "loading" && (
            <div role="status" className="px-3 py-2 text-slate-500">
              Searching…
            </div>
          )}
          {status === "error" && (
            <div role="alert" className="px-3 py-2 text-red-600">
              Could not search customers. Try again.
            </div>
          )}
          {status === "empty" && (
            <div className="px-3 py-2 text-slate-500">{searching ? "No customer found" : "No customers yet"}</div>
          )}
          {status === "ok" && (
            <>
              <ul id={listId} role="listbox" aria-label="Customers" className="max-h-72 overflow-y-auto">
                {items.map((customer, index) => (
                  <li
                    key={customer.id}
                    role="option"
                    aria-selected={index === active}
                    className={`px-3 py-2 cursor-pointer ${index === active ? "bg-slate-100" : "hover:bg-slate-50"}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(customer)}
                  >
                    {customer.name} · {customer.email}
                  </li>
                ))}
              </ul>
              {!searching && <div className="px-3 py-2 text-xs text-slate-500 border-t border-slate-100">{CUSTOMER_PICKER_HINT}</div>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default CustomerPicker;
