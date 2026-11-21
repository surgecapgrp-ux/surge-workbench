// DOM helpers keep keyboard context intact when a view updates.
let controlId = 0;
export function connectLabels(root) {
  for (const label of root.querySelectorAll('label')) {
    const control = label.querySelector('input,select,textarea');
    if (!control) continue;
    control.id ||= `review-control-${++controlId}`;
    label.htmlFor = control.id;
  }
}

export function rememberFocus(root) {
  const active = document.activeElement;
  if (!root.contains(active)) return () => {};
  const key = ['id', 'data-filter', 'data-view', 'data-tx', 'data-source', 'data-period', 'data-chain', 'data-saved', 'data-action']
    .find(attribute => active.hasAttribute(attribute));
  const selector = key ? `[${key}="${CSS.escape(active.getAttribute(key))}"]` : null;
  return () => {
    if (active.isConnected) return;
    const replacement = selector && root.querySelector(selector);
    (replacement || document.querySelector('#page-title'))?.focus({ preventScroll: true });
  };
}

// Keep the search controls connected. This also preserves composition input.
export function replaceViewContent(root, html, preserveSearch = true) {
  const restore = rememberFocus(root);
  const next = document.createElement('div');
  next.innerHTML = html; // Caller supplies escaped application templates.
  let kept = preserveSearch && root.querySelector('.search-block');
  let counterpart = next.querySelector('.search-block');
  if (!kept || !counterpart) {
    root.replaceChildren(...next.childNodes);
  } else {
    while (kept !== root) {
      const parent = kept.parentNode;
      const nextParent = counterpart.parentNode;
      const siblings = [...nextParent.childNodes];
      const split = siblings.indexOf(counterpart);
      for (const child of [...parent.childNodes]) if (child !== kept) child.remove();
      for (const child of siblings.slice(0, split)) parent.insertBefore(child, kept);
      for (const child of siblings.slice(split + 1)) parent.append(child);
      kept = parent;
      counterpart = nextParent;
    }
  }
  connectLabels(root);
  restore();
}

export function focusDialogStep(dialog) {
  const destructive = dialog.querySelector('[data-action="confirm-delete-review"],[data-action="exparsed-discard-confirm"]');
  const target = destructive
    ? dialog.querySelector('.modal-footer [data-action="close-modal"]')
    : dialog.querySelector('.modal-body input:not([disabled]),.modal-body select:not([disabled]),.modal-body textarea:not([disabled]),.modal-body button:not([disabled])')
      || dialog.querySelector('.modal-footer button') || dialog.querySelector('[data-action="close-modal"]');
  target?.setAttribute('autofocus', '');
  if (dialog.open) target?.focus({ preventScroll: true });
}
