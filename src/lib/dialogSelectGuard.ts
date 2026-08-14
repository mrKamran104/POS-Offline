function isReactSelectNode(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('[class*="payilo-select"]') || target.closest('#payilo-select-menu-portal')
  );
}

/** Prevent Radix dialog from swallowing clicks on react-select menus (body-portaled). */
export function dialogSelectOutsideGuard(e: Event) {
  if (isReactSelectNode(e.target)) {
    e.preventDefault();
  }
}
