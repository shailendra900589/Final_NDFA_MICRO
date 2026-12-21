import React, { useEffect, useRef, useState } from 'react';

export default function CollectionSelect({ id, value, options, onChange, placeholder = '—', disabled = false }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const wrapper = useRef(null);
  const trigger = useRef(null);
  const input = useRef(null);
  const matches = options.filter((option) => option.label.toLowerCase().includes(search.trim().toLowerCase()));

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    function closeOutside(event) {
      if (!wrapper.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  function select(next) {
    if (options.find(option => option.value === next)?.disabled) return;
    if (next !== value) onChange(next);
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div ref={wrapper} className="collection-select" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
    }}>
      <button ref={trigger} id={id} type="button" className="form-control collection-select-trigger" disabled={disabled}
        aria-expanded={open} aria-controls={open ? `${id}-options` : undefined} onClick={() => { if (!disabled) { setSearch(''); setOpen(!open); } }}>
        <span>{options.find((option) => option.value === value)?.label || placeholder}</span><span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="collection-select-menu" id={`${id}-options`}>
          <input ref={input} className="form-control" value={search} placeholder="Search..." aria-label="Search options"
            onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); if (matches.length) select(matches[0].value); }
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                wrapper.current?.querySelector('.collection-select-options button')?.focus();
              }
            }} />
          <div className="collection-select-options">
            {matches.map((option, index) => (
              <button key={`${option.value}_${index}`} type="button" disabled={Boolean(option.disabled)} className={option.value === value ? 'is-selected' : ''}
                onClick={() => select(option.value)}>{option.label}</button>
            ))}
            {!matches.length && <span className="text-muted">No matching options</span>}
          </div>
        </div>
      )}
    </div>
  );
}
