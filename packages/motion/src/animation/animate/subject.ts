import type { Effect } from "../../effects/create"
import { propEffect } from "../../effects/prop"
import { styleEffect } from "../../effects/style"
import { svgEffect } from "../../effects/svg"
import { visualElementStore } from "../../render/store"
import { isNumericalString } from "../../value-types/find"
import { motionValue } from "../../value/index"

/**
 * Effects that `animate()` can render a subject with, first match wins:
 * those added with `animate.addEffect()`, then SVG, HTML and objects.
 */
export const effects: Effect<any>[] = []

const builtIn = [svgEffect, styleEffect, propEffect]

const noProps = {}

const owners = /* @__PURE__ */ new WeakMap<object, any>()

/**
 * What animates `subject`'s values: its mounted visual element, or a light
 * owner that keeps its values in the subject's effect (so `animate()`,
 * `styleEffect()` and `drag()` share them) and reads missing values from
 * the subject. Either way values are created through `getValue()` and
 * owned by it, so WAAPI eligibility can be read from `owner.current` and
 * `owner.getProps()`.
 */
export const getOwner = (subject: any): any => {
    const entry: any = visualElementStore.get(subject)
    if (entry?.scheduleRender) return entry
    let owner = owners.get(subject)
    if (!owner) {
        const effect =
            effects.find((e) => e.test?.(subject)) ||
            builtIn.find((e) => e.test!(subject))!
        owners.set(
            subject,
            (owner = {
                current: subject,
                getProps: () => noProps,
                latestValues: noProps,
                getValue: (key: string) => {
                    let value = effect.get(subject, key)
                    if (!value) {
                        // Elements are read in the read step, objects now.
                        value = motionValue(
                            effect === styleEffect || effect === svgEffect
                                ? undefined
                                : owner.readValue(key),
                            { owner }
                        )
                        effect.bind_
                            ? effect.bind_(subject, key, value)
                            : effect(subject, { [key]: value })
                    }
                    return value
                },
                readValue: (key: string) => {
                    const v = effect.read?.(subject, key)
                    return isNumericalString(v) ? parseFloat(v) : v
                },
            })
        )
    }
    return owner
}
