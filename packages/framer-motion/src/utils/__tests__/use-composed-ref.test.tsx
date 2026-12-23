import { renderHook } from "@testing-library/react"
import { createRef } from "react"
import { useComposedRefs } from "../use-composed-ref"

const compose = (...refs: any[]) =>
    renderHook(() => useComposedRefs<string>(...refs)).result.current as (
        value: string | null
    ) => void | VoidFunction

describe("useComposedRefs", () => {
    test("sets ref objects and calls callback refs", () => {
        const object = createRef<string>()
        const callback = jest.fn()
        const ref = compose(object, callback, undefined, null)

        expect(ref("a")).toBeUndefined()
        expect(object.current).toBe("a")
        expect(callback).toHaveBeenLastCalledWith("a")

        ref(null)
        expect(object.current).toBe(null)
        expect(callback).toHaveBeenLastCalledWith(null)
    })

    test("returns a cleanup if a callback ref does, which clears the other refs", () => {
        const object = createRef<string>()
        const cleanup = jest.fn()
        const withCleanup = jest.fn(() => cleanup)
        const callback = jest.fn()

        const clear = compose(object, withCleanup, callback)("a")
        ;(clear as VoidFunction)()

        expect(cleanup).toHaveBeenCalledTimes(1)
        expect(withCleanup).toHaveBeenCalledTimes(1)
        expect(object.current).toBe(null)
        expect(callback).toHaveBeenLastCalledWith(null)
    })
})
