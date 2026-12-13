/**
 * Review R3: `interrupt: "immediate"` starts a second view transition while
 * the first runs. The browser skips the first one, whose `finished` then
 * settles and runs its cleanups. Those remove the inline
 * `view-transition-name` from elements the second transition has named
 * (it read the first one's generated name as an author name and did not
 * set its own), so the second transition captures no layer for them.
 * Spec 23 §26, §41.
 */
import { animateView } from "motion"

interface MockTransition {
    skip: VoidFunction
}

const names: string[] = []

/**
 * jsdom drops `view-transition-*` properties: keep them, inline and
 * computed (from the inline value), as a browser does.
 */
const extra = new WeakMap<CSSStyleDeclaration, Map<string, string>>()
const proto = CSSStyleDeclaration.prototype
const { setProperty, getPropertyValue, removeProperty } = proto
const originalGetComputedStyle = window.getComputedStyle
const isExtra = (name: string) => name.startsWith("view-transition")
const map = (style: CSSStyleDeclaration) => {
    let m = extra.get(style)
    m || extra.set(style, (m = new Map()))
    return m
}

beforeAll(() => {
    proto.setProperty = function (name: string, value: string, p?: string) {
        if (!isExtra(name)) return setProperty.call(this, name, value, p)
        map(this).set(name, value)
    }
    proto.getPropertyValue = function (name: string) {
        if (!isExtra(name)) return getPropertyValue.call(this, name)
        return map(this).get(name) ?? ""
    }
    proto.removeProperty = function (name: string) {
        if (!isExtra(name)) return removeProperty.call(this, name)
        const value = map(this).get(name) ?? ""
        map(this).delete(name)
        return value
    }
    window.getComputedStyle = ((el: Element, pseudo?: string) => {
        const computed = originalGetComputedStyle(el, pseudo)
        const inline = (el as HTMLElement).style
        return new Proxy(computed, {
            get(target, key) {
                if (key === "getPropertyValue") {
                    return (name: string) =>
                        isExtra(name)
                            ? map(inline).get(name) || "none"
                            : target.getPropertyValue(name)
                }
                const value = (target as any)[key]
                return typeof value === "function" ? value.bind(target) : value
            },
        })
    }) as any
})

afterAll(() => {
    Object.assign(proto, { setProperty, getPropertyValue, removeProperty })
    window.getComputedStyle = originalGetComputedStyle
})

beforeEach(() => {
    names.length = 0
    let running: MockTransition | undefined
    ;(document as any).startViewTransition = (cb: () => Promise<void>) => {
        // A new transition skips the running one
        running?.skip()
        let resolveFinished!: VoidFunction
        const finished = new Promise<void>((r) => (resolveFinished = r))
        // The update runs at the next rendering opportunity (a task later)
        const updateCallbackDone = new Promise<void>((resolve) =>
            setTimeout(() => Promise.resolve(cb()).then(resolve), 0)
        )
        const ready = updateCallbackDone.then(() => {
            // New state captured here: record the names elements carry
            document
                .querySelectorAll(".box")
                .forEach((el) =>
                    names.push(
                        (el as HTMLElement).style.getPropertyValue(
                            "view-transition-name"
                        )
                    )
                )
        })
        const transition = {
            skip: () => resolveFinished(),
        }
        running = transition
        updateCallbackDone.then(() => setTimeout(resolveFinished, 50))
        ;(document as any).getAnimations = () => []
        return {
            updateCallbackDone,
            ready,
            finished,
            skipTransition: transition.skip,
        }
    }
})

afterEach(() => {
    delete (document as any).startViewTransition
    delete (document as any).getAnimations
    document.body.innerHTML = ""
})

test("an immediate interrupt keeps the names it needs", async () => {
    const box = document.body.appendChild(document.createElement("div"))
    box.className = "box"
    const first = animateView(() => {}).add(box)
    await Promise.resolve()
    await Promise.resolve()

    const second = animateView(() => {}, { interrupt: "immediate" }).add(box)
    await Promise.all([first, second])

    // names[1]: what the interrupting transition captured
    expect(names.length).toBe(2)
    expect(names[1]).toMatch(/^motion-view-/)
})

test("control: queued transitions name the element each time", async () => {
    const box = document.body.appendChild(document.createElement("div"))
    box.className = "box"
    const first = animateView(() => {}).add(box)
    const second = animateView(() => {}).add(box)
    await Promise.all([first, second])
    expect(names.length).toBe(2)
    expect(names[0]).toMatch(/^motion-view-/)
    expect(names[1]).toMatch(/^motion-view-/)
})
