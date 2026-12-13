// Review R1: setting speed to 0 and back to a non-zero speed must resume
// playback (S10 §40: changing speed keeps the current time, no freeze).
import { animate, JSAnimation, MotionGlobalConfig } from "motion"
import { stepFrames } from "../../helpers/dom-frame-utils"

const manualDriver = () => {
  let now = 0
  let update: ((t: number) => void) | null = null
  return {
    driver: (u: (t: number) => void) => ({
      start: () => (update = u),
      stop: () => (update = null),
      now: () => now,
    }),
    step: (ms: number) => {
      now += ms
      update?.(now)
    },
  }
}

beforeEach(() => {
  MotionGlobalConfig.useManualTiming = true
})
afterEach(() => {
  MotionGlobalConfig.useManualTiming = false
})

describe("speed 0 then speed 1", () => {
  test("JSAnimation resumes", () => {
    const m = manualDriver()
    const output: number[] = []
    const animation = new JSAnimation({
      keyframes: [0, 100],
      duration: 100,
      ease: "linear",
      driver: m.driver,
      onUpdate: (v: number) => output.push(v),
    })
    m.step(0)
    m.step(20)
    animation.speed = 0
    m.step(20)
    animation.speed = 1
    m.step(20)
    m.step(20)
    expect(output[output.length - 1]).toBe(60)
    expect(animation.time).toBeCloseTo(0.06)
  })

  test("animate() on an object resumes", async () => {
    const o = { x: 0 }
    const animation = animate(o, { x: 100 }, { duration: 1, ease: "linear" })
    await stepFrames(200)
    animation.speed = 0
    await stepFrames(200)
    animation.speed = 1
    const paused = o.x
    await stepFrames(200)
    expect(o.x).toBeGreaterThan(paused + 10)
  })

  test("a timeline resumes", async () => {
    const o = { x: 0 }
    const timeline = animate([[o, { x: 100 }, { duration: 1, ease: "linear" }]])
    await stepFrames(200)
    timeline.speed = 0
    await stepFrames(200)
    timeline.speed = 1
    const paused = o.x
    await stepFrames(200)
    expect(o.x).toBeGreaterThan(paused + 10)
  })
})
