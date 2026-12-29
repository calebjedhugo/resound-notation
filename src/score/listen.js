/**
 * Listens to a window without keeping the listener's owner alive: a score may be dropped without `destroy()`.
 * @param {Window} target
 * @param {string[]} types
 * @param {Object} owner
 * @param {(owner: Object, event: Event) => void} handle - must not hold the owner itself: not made in one of its methods
 * @param {AddEventListenerOptions} [options]
 * @returns {() => void} ends it
 */
export function listen(target, types, owner, handle, options) {
  const held = new WeakRef(owner);
  const heard = (event) => {
    const it = held.deref();
    if (it) handle(it, event);
    else stop();
  };
  const stop = () => types.forEach((type) => target.removeEventListener(type, heard, options));
  types.forEach((type) => target.addEventListener(type, heard, options));
  return stop;
}
