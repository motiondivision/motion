/**
 * Port of packages/framer-motion/src/jest.setup.tsx: the event and render
 * helpers that the React tests import. The global polyfills live in
 * setup-react.ts, which installs PointerEventFake from this module.
 */
// Get fireEvent from the native testing library
// because @testing-library/react one switches out pointerEnter and pointerLeave
import { fireEvent, getByTestId } from "@testing-library/dom"
import { render as testRender } from "@testing-library/react"
import { act, Fragment, StrictMode } from "react"

/**
 * Stub PointerEvent - this is so we can pass through PointerEvent.isPrimary
 */
const pointerEventProps = ["isPrimary", "pointerType", "button"]
export class PointerEventFake extends Event {
  constructor(type: any, props: any) {
    super(type, props)
    if (!props) return
    pointerEventProps.forEach((prop) => {
      if (props[prop] !== null) {
        this[prop as keyof typeof this] = props[prop]
      }
    })
  }
}

export const click = (element: Element) =>
  act(() => {
    fireEvent.click(element)
  })
export const pointerEnter = (element: Element, options?: any) =>
  act(() => {
    fireEvent.pointerEnter(
      element,
      // Emulate buttonless pointer event for enter/leave
      new PointerEventFake("pointerenter", {
        pointerType: "mouse",
        button: -1,
        ...options,
      })
    )
  })
export const pointerLeave = (element: Element, options?: any) =>
  act(() => {
    fireEvent.pointerLeave(
      element,
      new PointerEventFake("pointerleave", {
        pointerType: "mouse",
        button: -1,
        ...options,
      })
    )
  })
export const pointerDown = (element: Element) =>
  act(() => {
    fireEvent.pointerDown(
      element,
      new PointerEventFake("pointerdown", { isPrimary: true })
    )
  })
export const pointerUp = (element: Element) =>
  act(() => {
    fireEvent.pointerUp(
      element,
      new PointerEventFake("pointerup", { isPrimary: true })
    )
  })
export const pointerMove = (element: Element) =>
  act(() => {
    fireEvent.pointerMove(
      element,
      new PointerEventFake("pointermove", { isPrimary: true })
    )
  })
export const pointerCancel = (element: Element) =>
  act(() => {
    fireEvent.pointerCancel(
      element,
      new PointerEventFake("pointercancel", { isPrimary: true })
    )
  })
export const focus = (element: HTMLElement, testId: string) =>
  act(() => {
    getByTestId(element, testId).focus()
  })
export const blur = (element: HTMLElement, testId: string) =>
  act(() => {
    getByTestId(element, testId).blur()
  })

export const render = (children: any, isStrict = true) => {
  const Wrapper = isStrict ? StrictMode : Fragment

  const renderReturn = testRender(<Wrapper>{children}</Wrapper>)

  return {
    ...renderReturn,
    rerender: (children: any) =>
      renderReturn.rerender(<Wrapper>{children}</Wrapper>),
  }
}
