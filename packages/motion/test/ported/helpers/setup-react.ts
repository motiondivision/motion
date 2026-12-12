/**
 * Setup for tests ported from packages/framer-motion (jest.setup.tsx):
 * jest-dom matchers and the jsdom polyfills the old setup installed.
 */
import "@testing-library/jest-dom/vitest"
import { PointerEventFake } from "./jest-setup"

;(globalThis as any).PointerEvent = PointerEventFake

// Stub ResizeObserver
if (!(globalThis as any).ResizeObserver) {
  ;(globalThis as any).ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any
}

// Stub scrollTo
const noop = () => {}
Object.defineProperty(globalThis, "scrollTo", { value: noop, writable: true })

