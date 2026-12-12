// Ported from packages/framer-motion/src/animation/__tests__/manual-frameloop.test.tsx
// Manual port: the original stubs requestAnimationFrame and then require()s
// Motion. Here the setup file has already loaded Motion, so reset the module
// registry and import the public entry points again after stubbing.
/**
 * #2496: Driving Motion's frameloop without window.requestAnimationFrame,
 * e.g. from an XRSession's requestAnimationFrame during an immersive WebXR
 * session, where window.requestAnimationFrame stops firing.
 */

// window.requestAnimationFrame exists but never fires. The frameloop
// captures it when it's first imported, so stub it before importing Motion.
const raf = vi.fn(() => 0)
;(window as any).requestAnimationFrame = raf

vi.resetModules()
const { MotionGlobalConfig, frameData, frameSteps, processFrame, time } = await import("motion")
const { motion, processFrame: publicProcessFrame } = await import("motion/react-sync")
const { render } = await import("../../helpers/jest-setup")

afterEach(() => {
  MotionGlobalConfig.useManualTiming = false
})

describe("driving the frameloop manually", () => {
  test("animates a motion component with the existing exports", () => {
    MotionGlobalConfig.useManualTiming = true

    const tick = (timestamp: number) => {
      frameData.delta = timestamp - frameData.timestamp
      frameData.timestamp = timestamp
      /**
       * Needed when processing several frames in one synchronous
       * block, as time.now() is cached until the next microtask.
       * Without it, motion components don't schedule a render.
       */
      time.set(timestamp)
      frameData.isProcessing = true
      for (const step in frameSteps) (frameSteps as any)[step].process(frameData)
      frameData.isProcessing = false
    }

    tick(0)
    const { container } = render(
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 1, ease: "linear" }}
      />
    )
    const element = container.firstChild as HTMLElement

    tick(500)
    expect(parseFloat(element.style.opacity)).toBeCloseTo(0.5)

    tick(1000)
    expect(element.style.opacity).toBe("1")
    expect(raf).toHaveBeenCalled()
  })

  test("processFrame animates a motion component", () => {
    expect(publicProcessFrame).toBe(processFrame)
    MotionGlobalConfig.useManualTiming = true

    processFrame(0)
    const { container } = render(
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 1, ease: "linear" }}
      />
    )
    const element = container.firstChild as HTMLElement

    /**
     * Several frames in one synchronous block. JSDOM has no WAAPI, so
     * opacity animates in JS here. In a browser it would run as WAAPI,
     * which processFrame doesn't drive.
     */
    processFrame(500)
    expect(parseFloat(element.style.opacity)).toBeCloseTo(0.5)

    processFrame(1000)
    expect(element.style.opacity).toBe("1")
  })
})
