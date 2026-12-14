import { resolveMiniKeyframes } from "../animation/mini/start"
import { getValueTransition } from "../animation/transition"
import type {
    AnimationOptions,
    DOMKeyframesDefinition,
    Transition,
} from "../animation/types"
import { readStyle } from "../animation/waapi/style"
import { addToScope } from "../scope/current"
import { warnOnce } from "../utils/errors"
import {
    type ElementOrSelector,
    resolveElements,
} from "../utils/resolve-elements"
import { toViewControls, type ViewAnimationControls } from "./controls"
import {
    mergeTransition,
    toFadeTiming,
    toViewTiming,
    type ViewTiming,
} from "./timing"
import { getViewAnimationLayerInfo } from "./utils"

export type { ViewAnimationControls }

export type AnimateViewOptions = AnimationOptions & {
    /** `"wait"` (default) queues behind a running view animation. */
    interrupt?: "wait" | "immediate"
}

export interface ViewAnimationBuilder
    extends PromiseLike<ViewAnimationControls> {
    add(target: ElementOrSelector, newTarget?: ElementOrSelector): this
    "new"(keyframes: DOMKeyframesDefinition, options?: Transition): this
    old(keyframes: DOMKeyframesDefinition, options?: Transition): this
    enter(keyframes: DOMKeyframesDefinition, options?: Transition): this
    exit(keyframes: DOMKeyframesDefinition, options?: Transition): this
    layout(options?: Transition): this
    crop(enabled?: boolean): this
    group(enabled?: boolean): this
    class(name: string): this
}

type Kind = "new" | "old" | "enter" | "exit" | "layout"

/**
 * The page (no target) or the elements of one `add()` call, with the
 * arguments of the methods called after it.
 */
interface Subject {
    target_?: ElementOrSelector
    to_?: ElementOrSelector
    from_?: Element[]
    names_: string[]
    [method: string]: any
}

/**
 * The box, border radius and overflow of a layer's element.
 */
type Measure = [DOMRect, string, string]

interface Layer {
    /** The arguments of every subject that names this layer, merged. */
    cfg_: Subject
    old_?: Measure
    new_?: Measure
    crop_?: boolean
    index_: { [kind: string]: number }
    count_?: { [kind: string]: number }
}

interface Job {
    update_: () => any
    subjects_: Subject[]
    options_: Transition
    resolve_: (controls: ViewAnimationControls) => void
    reject_: (error: unknown) => void
    skip_?: boolean
    vt_?: any
    /** Ends the job: its cleanups run once. */
    done_?: VoidFunction
}

const queue: Job[] = []
let current: Job | undefined
let id = 0

const next = () => {
    current || (queue.length && start(queue.shift()!))
}

const getStyle = (element: Element, pseudo?: string) =>
    getComputedStyle(element, pseudo)

const start = (job: Job, flushed: Job[] = []) => {
    current = job
    const jobs = [...flushed, job]
    const { subjects_: subjects, options_: options } = job
    const [root] = subjects
    const doc = globalThis.document as any
    const html = doc?.documentElement
    const layers: { [name: string]: Layer } = {}
    const names = new Map<Element, string>()
    const cleanups: VoidFunction[] = []

    const update = async () => {
        for (const { update_ } of jobs) await update_()
    }
    const settle = (result: Promise<any>) =>
        result.then(
            (controls) => jobs.forEach((j) => j.resolve_(controls)),
            (error) => jobs.forEach((j) => j.reject_(error))
        )
    const done = (job.done_ = () => {
        cleanups.forEach((cleanup) => cleanup())
        cleanups.length = 0
        if (current === job) {
            current = undefined
            next()
        }
    })

    if (job.skip_ || !doc?.startViewTransition) {
        settle(update().then(() => toViewControls([]))).then(done)
        return
    }

    const setInline = (element: Element, name: string, value: string) => {
        const { style } = element as HTMLElement
        style.setProperty(name, value)
        cleanups.push(() => style.removeProperty(name))
    }

    /**
     * Its layer name: `name`, the author's, or a generated one.
     */
    const nameOf = (element: Element, name?: string) => {
        let layer = names.get(element)
        if (!layer) {
            layer = getStyle(element).getPropertyValue("view-transition-name")
            if (name || !layer || layer === "none") {
                setInline(
                    element,
                    "view-transition-name",
                    (layer = name || "motion-view-" + ++id)
                )
            }
            names.set(element, layer)
        }
        return layer
    }

    const visit = (
        subject: Subject,
        element: Element,
        isNew?: boolean,
        name?: string
    ) => {
        const layerName = nameOf(element, name)
        const layer = (layers[layerName] ||= { cfg_: {} as any, index_: {} })
        const style = getStyle(element)
        Object.assign(layer.cfg_, subject)
        const measure: Measure | undefined = element.getClientRects().length
            ? [
                  element.getBoundingClientRect(),
                  style.borderRadius,
                  style.overflow,
              ]
            : undefined
        isNew ? (layer.new_ = measure) : (layer.old_ = measure)
        subject.names_.includes(layerName) || subject.names_.push(layerName)
        subject.class &&
            setInline(element, "view-transition-class", subject.class[0])
        setInline(
            element,
            "view-transition-group",
            subject.group?.[0] === false ? "none" : "contain"
        )
    }

    for (const subject of subjects) {
        if (subject.target_) {
            subject.from_ = resolveElements(subject.target_)
            subject.from_.forEach((element) => visit(subject, element))
        }
    }

    const afterUpdate = () => {
        let css = ""
        for (const subject of subjects) {
            const { target_, to_, from_ } = subject
            if (!target_) continue
            const paired = to_ && from_!.map((element) => names.get(element))
            to_ &&
                from_!.forEach((element) =>
                    setInline(element, "view-transition-name", "none")
                )
            resolveElements(to_ || target_).forEach((element, i) =>
                visit(subject, element, true, paired && paired[i])
            )
        }
        for (const name in layers) {
            const layer = layers[name]
            const { cfg_, old_, new_ } = layer
            if (
                cfg_.crop
                    ? cfg_.crop[0] !== false
                    : old_ &&
                      new_ &&
                      Math.abs(
                          old_[0].width / old_[0].height -
                              new_[0].width / new_[0].height
                      ) > 0.01
            ) {
                layer.crop_ = true
                css += `::view-transition-group(${name}){overflow:clip}::view-transition-old(${name}),::view-transition-new(${name}){object-fit:cover;height:100%}`
            }
            if (cfg_.group?.[0] !== false && new_ && new_[2] !== "visible") {
                css += `::view-transition-group-children(${name}){overflow:clip}`
            }
        }
        if (css) {
            const style = doc.createElement("style")
            style.id = "motion-view"
            style.textContent = css
            doc.head.appendChild(style)
            cleanups.push(() => style.remove())
        }
    }

    const animateLayers = () => {
        const animations: Animation[] = []
        const byLayer: { [name: string]: { [type: string]: Animation[] } } = {}
        for (const animation of doc.getAnimations() as Animation[]) {
            const info = getViewAnimationLayerInfo(
                (animation.effect as KeyframeEffect)?.pseudoElement
            )
            if (info) {
                const types = (byLayer[info.layer] ||= {})
                ;(types[info.type] ||= []).push(animation)
            }
        }

        /**
         * Number each subject's layers for every kind of animation that
         * applies to them, so staggers count within the subject.
         */
        for (const { names_ } of subjects) {
            const count: Layer["count_"] = {}
            for (const name of names_) {
                const types = byLayer[name]
                const layer = layers[name]
                if (!types || layer.count_) continue
                layer.count_ = count
                const { old, new: isNew } = types
                const applies: [Kind, unknown][] = [
                    ["layout", 1],
                    ["enter", isNew && !old],
                    ["exit", old && !isNew],
                    ["new", isNew],
                    ["old", old],
                ]
                for (const [kind, applied] of applies) {
                    if (applied) {
                        layer.index_[kind] = count[kind] || 0
                        count[kind] = layer.index_[kind] + 1
                    }
                }
            }
        }

        const play = (animation: Animation, timing: ViewTiming) => {
            animation.effect!.updateTiming(timing)
            animations.push(animation)
        }

        for (const name in byLayer) {
            const types = byLayer[name]
            const layer = layers[name]
            const cfg = name === "root" ? root : layer?.cfg_
            const timingOf = (kind: Kind, transition: Transition) =>
                toViewTiming(
                    transition,
                    layer?.index_[kind],
                    layer?.count_?.[kind]
                )
            const pseudo = (type: string) =>
                `::view-transition-${type}(${name})`
            const layoutOn = cfg && (cfg !== root || cfg.layout)
            const layoutOptions = mergeTransition(options, cfg?.layout?.[0])
            const layoutTiming = timingOf("layout", layoutOptions)
            const fadeTiming = toFadeTiming(layoutOptions, layoutTiming)
            const hasOpacity: { [type: string]: boolean } = {}
            const blends: Animation[] = []

            types.group?.forEach((animation) =>
                layoutOn ? play(animation, layoutTiming) : animation.cancel()
            )
            if (layoutOn && layer?.crop_ && layer.old_ && layer.new_) {
                animations.push(
                    html.animate(
                        { borderRadius: [layer.old_[1], layer.new_[1]] },
                        {
                            ...layoutTiming,
                            fill: "both",
                            pseudoElement: pseudo("group"),
                        }
                    )
                )
            }

            for (const type of ["old", "new"]) {
                const images = types[type]
                if (!images) continue
                const isNew = type === "new"
                const only = isNew
                    ? !types.old && "enter"
                    : !types.new && "exit"
                const sources = (
                    [
                        [type, cfg?.[type]],
                        [only, only && cfg?.[only]],
                    ] as [Kind, any[]][]
                ).filter(([, args]) => args)
                const fades: Animation[] = []
                for (const image of images) {
                    ;(image.effect as KeyframeEffect)
                        .getKeyframes()
                        .some((keyframe) => "mixBlendMode" in keyframe)
                        ? blends.push(image)
                        : fades.push(image)
                }

                if (sources.length || !layoutOn) {
                    fades.forEach((fade) => fade.cancel())
                } else {
                    fades.forEach((fade) => play(fade, fadeTiming))
                    hasOpacity[type] = true
                }

                for (const [kind, [keyframes, override]] of sources) {
                    const transition = mergeTransition(options, override)
                    for (const key in keyframes) {
                        if (process.env.NODE_ENV !== "production") {
                            if (
                                /^([xyz]|(translate|scale|rotate)[XYZ]|skew[XY]?|transformPerspective)$/.test(
                                    key
                                )
                            ) {
                                warnOnce(
                                    false,
                                    `animateView: the "${key}" shorthand has no effect on view transition layers. Use "transform" instead.`
                                )
                                continue
                            }
                        }
                        if (key === "opacity") hasOpacity[type] = true
                        const mirrored =
                            kind === "enter" ? cfg.exit?.[0]?.[key] : null
                        animations.push(
                            html.animate(
                                {
                                    [key]: resolveMiniKeyframes(
                                        html,
                                        key,
                                        keyframes[key],
                                        (): any =>
                                            mirrored != null
                                                ? [].concat(mirrored).pop()
                                                : key === "opacity"
                                                ? +!isNew
                                                : readStyle(
                                                      html,
                                                      key,
                                                      pseudo(type)
                                                  )
                                    ),
                                },
                                {
                                    ...timingOf(
                                        kind,
                                        getValueTransition(transition, key)!
                                    ),
                                    fill: "both",
                                    pseudoElement: pseudo(type),
                                }
                            )
                        )
                    }
                }
            }

            blends.forEach((blend) =>
                hasOpacity.old && hasOpacity.new
                    ? play(blend, fadeTiming)
                    : blend.cancel()
            )
        }

        return toViewControls(animations, finished)
    }

    const vt = (job.vt_ = doc.startViewTransition(async () => {
        await update()
        afterUpdate()
    }))
    const finished = vt.finished.then(done, done)
    settle(
        vt.ready.then(animateLayers, () =>
            vt.updateCallbackDone.then(() => toViewControls([], finished))
        )
    )
}

/**
 * Animates the change `update` makes to the DOM with the View Transition
 * API. By default nothing animates: the builder picks layers (`add`) and
 * how their images animate. Calls queue behind a running view animation
 * unless `interrupt: "immediate"`. Where the API is missing, `update`
 * still runs.
 */
export const animateView = (
    update: () => void | Promise<void>,
    { interrupt, ...options }: AnimateViewOptions = {}
): ViewAnimationBuilder => {
    let subject: Subject = { names_: [] }
    const job = {
        update_: update,
        subjects_: [subject],
        options_: options,
    } as Job
    const promise = new Promise<ViewAnimationControls>((resolve, reject) => {
        job.resolve_ = resolve
        job.reject_ = reject
    })
    const builder: any = {
        add: (target_: ElementOrSelector, to_?: ElementOrSelector) => {
            job.subjects_.push((subject = { target_, to_, names_: [] }))
            return builder
        },
        then: (onResolve: any, onReject: any) =>
            promise.then(onResolve, onReject),
    }
    for (const method of [
        "new",
        "old",
        "enter",
        "exit",
        "layout",
        "crop",
        "group",
        "class",
    ]) {
        builder[method] = (...args: any[]) => {
            subject[method] = args
            return builder
        }
    }
    addToScope(() => {
        job.skip_ = true
        job.vt_?.skipTransition()
    })
    queueMicrotask(() => {
        if (interrupt === "immediate") {
            const flushed = queue.splice(0)
            // The running job lets go of its names before this one reads them
            current?.done_?.()
            start(job, flushed)
        } else {
            queue.push(job)
            next()
        }
    })
    return builder
}
