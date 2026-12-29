import { GroupAnimation } from "../GroupAnimation"
import { GroupAnimationWithThen } from "../GroupAnimationWithThen"
import { AnimationPlaybackControlsWithThen } from "../types"

function createTestAnimationControls(
    partialControls?: Partial<AnimationPlaybackControlsWithThen>
): AnimationPlaybackControlsWithThen {
    return {
        time: 1,
        speed: 1,
        duration: 10,
        iterationDuration: 10,
        startTime: 0,
        state: "running",
        stop: () => {},
        play: () => {},
        pause: () => {},
        then: (resolve: VoidFunction) => {
            return Promise.resolve().then(resolve)
        },
        finished: Promise.resolve(),
        attachTimeline: () => () => {},
        complete: () => {},
        cancel: () => {},
        ...partialControls,
    }
}

describe("GroupAnimation", () => {
    test("Filters undefined animations", () => {
        const a = createTestAnimationControls()

        const controls = new GroupAnimation([undefined, a])

        expect(controls.animations[0]).toBe(a)
    })

    test("Gets time", () => {
        const a = createTestAnimationControls({
            time: 5,
        })

        const controls = new GroupAnimation([a])

        expect(controls.time).toBe(5)
    })

    test("Sets time", () => {
        const a = createTestAnimationControls({
            time: 5,
        })

        const b = createTestAnimationControls({
            time: 5,
        })

        const controls = new GroupAnimation([a, b])

        controls.time = 1

        expect(a.time).toBe(1)
        expect(b.time).toBe(1)
    })

    test("Calls play on all animations", () => {
        const a = createTestAnimationControls({
            time: 5,
            play: jest.fn(),
        })

        const b = createTestAnimationControls({
            time: 5,
            play: jest.fn(),
        })

        const controls = new GroupAnimation([a, b])

        controls.play()

        expect(a.play).toBeCalledTimes(1)
        expect(b.play).toBeCalledTimes(1)
    })

    test("Calls pause on all animations", () => {
        const a = createTestAnimationControls({
            time: 5,
            pause: jest.fn(),
        })

        const b = createTestAnimationControls({
            time: 5,
            pause: jest.fn(),
        })

        const controls = new GroupAnimation([a, b])

        controls.pause()

        expect(a.pause).toBeCalledTimes(1)
        expect(b.pause).toBeCalledTimes(1)
    })

    test(".then() returns Promise", () => {
        const controls = new GroupAnimationWithThen([])
        controls.then(() => {}).then(() => {})
    })

    test("passes a child's rejection to the rejection handler only", async () => {
        const error = new Error("interrupted")
        const controls = new GroupAnimationWithThen([
            createTestAnimationControls({ finished: Promise.reject(error) }),
        ])
        const resolve = jest.fn()
        const reject = jest.fn()

        await controls.then(resolve, reject)
        expect(reject).toHaveBeenCalledWith(error)
        expect(resolve).not.toHaveBeenCalled()
    })

    test("allows a rejection handler without a resolution handler", async () => {
        const controls = new GroupAnimationWithThen([])
        const reject = jest.fn()
        await controls.then(undefined, reject)
        expect(reject).not.toHaveBeenCalled()
    })

    test("Resolves if all promises are already resolved", async () => {
        const aOnComplete = jest.fn()
        const a = createTestAnimationControls({})

        const bOnComplete = jest.fn()
        const b = createTestAnimationControls({})

        a.then(() => aOnComplete())
        b.then(() => bOnComplete())

        const controls = new GroupAnimation([a, b])

        await controls

        expect(aOnComplete).toBeCalled()
        expect(bOnComplete).toBeCalled()
    })

    test("Resolves when all promises are resolved", async () => {
        const aOnComplete = jest.fn()
        const a = createTestAnimationControls({})

        const bOnComplete = jest.fn()
        const b = createTestAnimationControls({})

        a.then(() => aOnComplete())
        b.then(() => bOnComplete())

        const controls = new GroupAnimation([a, b])

        await controls

        expect(aOnComplete).toBeCalled()
        expect(bOnComplete).toBeCalled()
    })

    test("Calls cancel on all animations", async () => {
        const a = createTestAnimationControls({
            cancel: jest.fn(),
        })
        const b = createTestAnimationControls({
            cancel: jest.fn(),
        })

        const controls = new GroupAnimation([a, b])

        controls.cancel()

        expect(a.cancel).toBeCalled()
        expect(b.cancel).toBeCalled()
    })

    test("Calls complete on all animations", async () => {
        const a = createTestAnimationControls({
            complete: jest.fn(),
        })
        const b = createTestAnimationControls({
            complete: jest.fn(),
        })

        const controls = new GroupAnimation([a, b])

        controls.complete()

        expect(a.complete).toBeCalled()
        expect(b.complete).toBeCalled()
    })

    test("Gets speed on all animations", async () => {
        const a = createTestAnimationControls({
            speed: 2,
        })
        const b = createTestAnimationControls({
            speed: 2,
        })

        const controls = new GroupAnimation([a, b])

        expect(controls.speed).toEqual(2)
    })

    test("Sets speed on all animations", async () => {
        const a = createTestAnimationControls({
            speed: 2,
        })
        const b = createTestAnimationControls({
            speed: 2,
        })

        const controls = new GroupAnimation([a, b])

        controls.speed = -1
        expect(a.speed).toEqual(-1)
        expect(b.speed).toEqual(-1)
    })

    test("Gets correct startTime", async () => {
        const a = createTestAnimationControls({
            startTime: 2,
        })
        const b = createTestAnimationControls({
            startTime: 2,
        })

        const controls = new GroupAnimation([a, b])

        expect(controls.startTime).toEqual(2)
    })

    test("Gets max duration", async () => {
        const a = createTestAnimationControls({
            duration: 3,
        })
        const b = createTestAnimationControls({
            duration: 2,
        })
        const c = createTestAnimationControls({
            duration: 1,
        })

        const controls = new GroupAnimation([a, b, c])

        expect(controls.duration).toEqual(3)
    })

    test("Returns idle playback defaults when all animations are skipped", () => {
        const controls = new GroupAnimation([undefined])

        expect(controls.state).toBe("idle")
        expect(controls.startTime).toBeNull()
        expect(controls.time).toBe(0)
        expect(controls.speed).toBe(1)
        expect(controls.duration).toEqual(0)
        expect(controls.iterationDuration).toEqual(0)
    })
})
