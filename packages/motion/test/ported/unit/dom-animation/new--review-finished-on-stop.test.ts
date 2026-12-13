// Review R1: JSAnimation resolves `finished` on stop() and cancel(), while
// NativeAnimation (and AnimateGroup, per the project decision that
// `finished` never resolves on stop/cancel) does not. Motion+ awaits
// both classes, so the two engines must agree.
import { JSAnimation, NativeAnimation } from "motion"
import { fakeAnimation } from "../../../plus/fake-waapi"

beforeEach(() => {
  ;(Element.prototype as any).animate = fakeAnimation
})
afterEach(() => {
  delete (Element.prototype as any).animate
})

const settled = async (p: Promise<unknown>) => {
  let done = false
  p.then(() => (done = true))
  await new Promise((r) => setTimeout(r, 5))
  return done
}

test.each(["stop", "cancel"] as const)(
  "JSAnimation and NativeAnimation agree on finished after %s()",
  async (method) => {
    const element = document.createElement("div")
    const native = new NativeAnimation({
      element,
      name: "opacity",
      keyframes: [0, 1],
      duration: 1000,
    })
    const js = new JSAnimation({ keyframes: [0, 1], duration: 1000 })
    const nativeFinished = native.finished
    const jsFinished = js.finished
    native[method]()
    js[method]()
    expect(await settled(jsFinished)).toBe(await settled(nativeFinished))
  }
)
