/**
 * Elements that `drag()` moves, so a drag of an outer arrangement
 * leaves presses on them to their own drag.
 */
export const draggedElements = new WeakSet<Element>()
