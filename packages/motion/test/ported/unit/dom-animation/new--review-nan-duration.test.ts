// Review R1: `duration: NaN` makes a tween that never finishes, holds its
// first keyframe and keeps the frame loop running forever.
import { animate, MotionGlobalConfig } from "motion"
import { stepFrames } from "../../helpers/dom-frame-utils"

beforeEach(() => {
  MotionGlobalConfig.useManualTiming = true
})
afterEach(() => {
  MotionGlobalConfig.useManualTiming = false
})

test("a NaN duration still finishes at the target", async () => {
  const o = { x: 0 }
  let finished = false
  animate(o, { x: 100 }, { duration: NaN }).then(() => (finished = true))
  await stepFrames(2000)
  expect(o.x).toBe(100)
  expect(finished).toBe(true)
})
