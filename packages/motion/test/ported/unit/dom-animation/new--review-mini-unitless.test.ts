// Review R1: mini animate() adds "px" to every number whose property name
// doesn't match a short prefix list, so unitless properties such as
// fillOpacity, strokeOpacity, flex and aspectRatio get invalid keyframes
// ("0.5px"), which WAAPI ignores (S10 §7 default value types, §31).
import { animate } from "motion/mini"
import { fakeAnimation } from "../../../plus/fake-waapi"

let calls: any[] = []
beforeEach(() => {
  calls = []
  ;(Element.prototype as any).animate = function (k: any, o: any) {
    calls.push(k)
    return fakeAnimation.call(this, k, o)
  }
})
afterEach(() => {
  delete (Element.prototype as any).animate
})

test.each([
  ["fillOpacity", 0.5],
  ["strokeOpacity", 0.5],
  ["flex", 1],
  ["aspectRatio", 2],
])("%s numbers stay unitless", (name, value) => {
  const element = document.createElementNS("http://www.w3.org/2000/svg", "rect")
  document.body.appendChild(element)
  animate(element, { [name]: [0, value] }, { duration: 0.1 })
  for (const keyframe of calls[0][name]) {
    expect(String(keyframe)).not.toMatch(/px$/)
  }
})
