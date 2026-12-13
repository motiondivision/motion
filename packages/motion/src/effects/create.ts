import type { MotionValue } from "../value"
import { addStyleValue } from "../render/add-style-value"
import { createNode, RenderNode, Writer } from "../render/node"
import { visualElementStore } from "../render/store"
import type { VisualElement } from "../render/VisualElement"

export type MotionValueMap = Record<string, MotionValue<any>>

export interface Effect<Target> {
    (target: Target, values: MotionValueMap): VoidFunction
    /** The motion value bound to `key` of a target, if any. */
    get(target: any, key: string): MotionValue | undefined
    /** The renderer that writes a target for this effect, if any. */
    state(target: any): RenderNode | VisualElement | undefined
    /** Whether this effect can render `subject` (for `animate()`). */
    test?(subject: any): boolean
    /** Reads the current value of `key` from a target. */
    read?(target: any, key: string): any
    /** Binds one value to one resolved target. Returns its unbind. */
    bind_?(target: any, key: string, value: MotionValue): VoidFunction
}

/**
 * Creates an effect that renders motion values to targets with `write`.
 *
 * Each target gets one renderer per kind of writer: a mounted visual
 * element that writes the same way, or a render node of the effect's own.
 * With `primary`, that node is also the target's entry in
 * `visualElementStore` when it has none, so `animate()` and the effect
 * share it.
 */
export const createEffect = <Target>(
    write: Writer,
    resolve: (target: Target) => ArrayLike<any>,
    primary?: boolean,
    test?: (subject: any) => boolean,
    read?: (target: any, key: string) => any
): Effect<Target> => {
    const nodes = new WeakMap<object, RenderNode>()

    const find = (target: any, create?: boolean) => {
        const entry: any = visualElementStore.get(target)
        if (entry && (entry.node_ || entry).write_ === write) return entry
        let node = nodes.get(target)
        if (create) {
            node || nodes.set(target, (node = createNode(target, write)))
            primary && !entry && visualElementStore.set(target, node)
        }
        return node
    }

    const bind = (target: any, key: string, value: MotionValue) => {
        const entry = find(target, true)
        if (entry.scheduleRender) {
            entry.addValue(key, value)
            return () => entry.getValue(key) === value && entry.removeValue(key)
        }
        const unbind = addStyleValue(target, entry, key, value)
        entry.mark_(key)
        return unbind
    }

    const effect = ((target, values) => {
        const unbinds: VoidFunction[] = []
        const targets = resolve(target)
        for (let i = 0; i < targets.length; i++) {
            for (const key in values) {
                unbinds.push(bind(targets[i], key, values[key]))
            }
        }
        return () => unbinds.forEach((unbind) => unbind())
    }) as Effect<Target>

    effect.get = (target, key) => find(target)?.values.get(key)
    // Resolving lets an active scope track the target.
    effect.bind_ = (target, key, value) => (
        resolve(target), bind(target, key, value)
    )
    effect.state = find
    effect.test = test
    effect.read = read

    return effect
}
