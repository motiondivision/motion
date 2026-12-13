import type { ResolvedValues } from "../animation/types"
import { frame, frameData } from "../frame"
import { SubscriptionManager } from "../utils/subscription-manager"
import { isMotionValue, MotionValue, motionValue } from "../value"
import { isNumericalString } from "../value-types/find"
import { addStyleValue } from "./add-style-value"
import { formatValue } from "./build/units"
import { cancelRender, createNode, RenderNode, Writer } from "./node"
import { readStyle } from "./read"
import { visualElementStore } from "./store"
import { transformPropOrder } from "./transform-props"
import { writeStyle } from "./write-style"

export interface VisualState {
    latestValues: ResolvedValues
    renderState?: any
}

export interface VisualElementOptions {
    parent?: VisualElement
    props: any
    presenceContext?: any
    visualState: VisualState
    reducedMotionConfig?: string
    blockInitialAnimation_?: boolean
}

export interface Box {
    x: { min: number; max: number }
    y: { min: number; max: number }
}

/**
 * A feature (gesture, layout...) attached to a visual element.
 */
export interface VisualElementFeature {
    mount?(): void
    update?(): void
    unmount?(): void
}

export interface FeatureDefinition {
    isEnabled(props: any): boolean
    Feature(visualElement: VisualElement): VisualElementFeature
}

/**
 * The renderer that owns one element's motion values.
 *
 * Every method is a prototype method and the engine calls them through
 * the instance (`ve.getProps()`, `ve.addValue()`, `ve.bind()`,
 * `ve.flush()`...), so instance overrides apply and `delete instance.x`
 * restores the class behaviour. The constructor never touches the DOM.
 *
 * Values are tracked in `latestValues` from `addValue` on. Once mounted,
 * each value is bound to the element with `bind()` and the element is
 * written in the frame's render step, only the keys that changed.
 */
export class VisualElement<Instance = any> {
    current: Instance | null = null
    parent?: VisualElement
    children = new Set<VisualElement>()
    depth: number
    props: any
    prevProps_?: any
    presenceContext: any
    latestValues: ResolvedValues
    renderState: any
    baseTarget_: ResolvedValues
    values = new Map<string, MotionValue>()
    options: any
    blockInitialAnimation_: boolean
    reducedMotionConfig?: string
    type?: string

    /** Set by layout and animation features. */
    projection?: any
    animationState_?: any

    /** Feature definitions available to this element, by key. */
    featureDefinitions?: Record<string, FeatureDefinition>
    /** Running features, by key. */
    features: Record<string, VisualElementFeature> = {}

    node_: RenderNode
    events_: Record<string, SubscriptionManager> = {}
    /** The element's own `change` listeners, by key. */
    tracks_ = new Map<string, VoidFunction>()
    /** The results of `bind()`, by key. */
    unbinds_ = new Map<string, VoidFunction>()
    /** Motion values found in props by the last `update()`. */
    propValues_: Record<string, MotionValue> = {}
    updated_?: boolean

    constructor(
        {
            parent,
            props,
            presenceContext,
            reducedMotionConfig,
            blockInitialAnimation_,
            visualState,
        }: VisualElementOptions,
        options: any = {}
    ) {
        this.parent = parent
        this.depth = parent ? parent.depth + 1 : 0
        this.props = props
        this.presenceContext = presenceContext
        this.reducedMotionConfig = reducedMotionConfig
        this.blockInitialAnimation_ = !!blockInitialAnimation_
        this.latestValues = visualState.latestValues
        this.renderState = visualState.renderState
        this.baseTarget_ = { ...this.latestValues }
        this.options = options
        this.node_ = createNode(undefined, this.writer_(), this)
    }

    /** How the element is written. */
    writer_(): Writer {
        return writeStyle
    }

    mount(instance: Instance) {
        const node = this.node_
        this.current = node.element_ = instance
        node.style_ = undefined
        visualElementStore.set(instance, this)
        this.values.forEach((value, key) => this.bindValue_(key, value))
        this.parent?.children.add(this)
        node.dirty_.length && frame.render(node.render_)
    }

    unmount() {
        const { current } = this
        this.unbinds_.forEach((unbind) => unbind())
        this.unbinds_.clear()
        this.tracks_.forEach((untrack) => untrack())
        this.tracks_.clear()
        cancelRender(this.node_)
        this.values.forEach((value) => value.owner === this && value.stop())
        for (const key in this.features) this.features[key].unmount?.()
        this.features = {}
        this.parent?.children.delete(this)
        visualElementStore.get(current) === this &&
            visualElementStore.delete(current)
        this.current = null
    }

    /**
     * Keeps `latestValues[key]` in step with `value`.
     */
    track_(key: string, value: MotionValue) {
        this.latestValues[key] = value.get()
        this.tracks_.has(key) ||
            this.tracks_.set(
                key,
                value.on("change", (latest: any) => {
                    const node = this.node_
                    this.latestValues[key] = latest
                    this.updated_ = true
                    node.values.get(key) === value
                        ? node.mark_(key)
                        : frame.render(node.render_)
                })
            )
    }

    bindValue_(key: string, value: MotionValue) {
        this.track_(key, value)
        this.unbinds_.get(key)?.()
        this.unbinds_.set(
            key,
            this.bind(this.current as any, this.node_, key, value)
        )
    }

    /**
     * Binds a value to the mounted element for rendering. Called once per
     * value at mount, and for values added later.
     */
    bind(
        element: Element,
        node: RenderNode,
        key: string,
        value: MotionValue
    ): VoidFunction {
        return addStyleValue(element, node, key, value)
    }

    update(props: any, presenceContext?: any) {
        const { transformTemplate } = this.props
        this.prevProps_ = this.props
        this.props = props
        this.presenceContext = presenceContext

        const prev = this.propValues_
        const next = (this.propValues_ = this.scrapeMotionValues_(props))
        for (const key in next) this.addValue(key, next[key])
        for (const key in prev) {
            !next[key] &&
                this.values.get(key) === prev[key] &&
                this.removeValue(key)
        }

        props.transformTemplate !== transformTemplate &&
            this.node_.mark_("transform")

        /**
         * An onUpdate needs latestValues every frame: values animating on
         * WAAPI move to the main thread.
         */
        props.onUpdate &&
            !this.prevProps_?.onUpdate &&
            this.values.forEach((value: any) =>
                value.animation?.toMainThread_?.()
            )
    }

    /**
     * The motion values in `props` that render to the element, by key.
     */
    scrapeMotionValues_(props: any): Record<string, MotionValue> {
        const found: Record<string, MotionValue> = {}
        const { style } = props
        for (const key in style) {
            isMotionValue(style[key]) && (found[key] = style[key])
        }
        return found
    }

    /**
     * The transform to write, given the generated one: the result of the
     * `transformTemplate` prop (which gets the formatted transform values
     * by name), if any. A `transform` set in the `style` prop wins over
     * independent transforms.
     */
    transform_(transform: string | undefined, generated: string) {
        const { transformTemplate, style } = this.getProps()
        if (!transformTemplate) {
            return style?.transform !== undefined
                ? this.latestValues.transform ?? transform
                : transform
        }
        const formatted: Record<string, string> = {}
        for (const key of transformPropOrder) {
            const value = this.latestValues[key]
            if (value !== undefined) formatted[key] = formatValue(key, value)
        }
        return transformTemplate(formatted, generated)
    }

    getProps() {
        return this.props
    }

    addValue(key: string, value: MotionValue) {
        if (this.values.get(key) !== value) {
            this.values.has(key) && this.removeValue(key)
            this.values.set(key, value)
            value.owner ||= this
            this.track_(key, value)
            if (this.current) {
                this.bindValue_(key, value)
                // A value with nothing yet doesn't clear what's there.
                value.get() !== undefined && this.node_.mark_(key)
            }
        }
    }

    removeValue(key: string) {
        this.values.delete(key)
        this.tracks_.get(key)?.()
        this.tracks_.delete(key)
        this.unbinds_.get(key)?.()
        this.unbinds_.delete(key)
        delete this.latestValues[key]
        this.node_.mark_(key)
    }

    hasValue(key: string) {
        return this.values.has(key)
    }

    /**
     * The motion value of `key`. With a default value, one is created (and
     * added through `addValue`) if there is none.
     */
    getValue(key: string, defaultValue?: any): MotionValue | undefined {
        let value = this.values.get(key)
        if (!value && defaultValue !== undefined) {
            value = motionValue(
                defaultValue === null ? undefined : defaultValue,
                {
                    owner: this,
                }
            )
            this.addValue(key, value)
        }
        return value
    }

    /**
     * The current value of `key`: its latest value, otherwise read from the
     * element. Numerical strings are parsed. Recorded as the base target.
     */
    readValue(key: string, _target?: any) {
        let value: any =
            this.latestValues[key] !== undefined || !this.current
                ? this.latestValues[key]
                : this.readValueFromInstance(this.current, key)
        if (isMotionValue(value)) value = value.get()
        if (typeof value === "string" && isNumericalString(value)) {
            value = parseFloat(value)
        }
        value != null && this.setBaseTarget(key, value)
        return value
    }

    readValueFromInstance(instance: any, key: string): any {
        return readStyle(instance, key)
    }

    setBaseTarget(key: string, value: any) {
        this.baseTarget_[key] = value
    }

    /**
     * The value `key` returns to when no animation targets it: from the
     * `initial` object, then a static `style` value, then the value it had
     * when first read.
     */
    getBaseTarget(key: string) {
        const { initial, style } = this.getProps()
        const fromInitial =
            typeof initial === "object" ? initial?.[key] : undefined
        const fromStyle = style?.[key]
        return fromInitial != null
            ? fromInitial
            : fromStyle !== undefined && !isMotionValue(fromStyle)
            ? fromStyle
            : this.baseTarget_[key]
    }

    getStaticValue(key: string) {
        return this.latestValues[key]
    }

    /**
     * Sets a value with no motion value. It is written in the next render.
     */
    setStaticValue(key: string, value: any) {
        this.latestValues[key] = value
        this.node_.mark_(key)
    }

    /**
     * Schedules a render: the transform is rebuilt (for a changed
     * `transformTemplate` or projection), changed values are written, and
     * `onUpdate` is called if values changed.
     */
    scheduleRender() {
        this.node_.mark_("transform")
    }

    /** Renders now (through the node, so whatever wraps its render runs). */
    render() {
        this.node_.render_()
    }

    renderFrame_() {
        if (this.current && this.node_.dirty_.length) this.flush()
        if (this.updated_) {
            if (frameData.isProcessing) {
                this.updated_ = false
                this.notify("Update", this.latestValues)
                this.getProps().onUpdate?.(this.latestValues)
            } else {
                // A write outside the frame loop leaves them to the next frame.
                frame.render(this.node_.render_)
            }
        }
        this.notify("Render")
    }

    /** Writes the changed values to the element. */
    flush() {
        const node = this.node_
        node.write_(node)
    }

    measureViewportBox(): Box {
        const {
            left = 0,
            right = 0,
            top = 0,
            bottom = 0,
        } = (this.current as any)?.getBoundingClientRect?.() || {}
        return { x: { min: left, max: right }, y: { min: top, max: bottom } }
    }

    /**
     * Starts the features enabled by the current props and updates the
     * running ones.
     */
    updateFeatures() {
        const { featureDefinitions: definitions, features } = this
        for (const key in definitions) {
            let feature = features[key]
            if (!feature && definitions[key].isEnabled(this.getProps())) {
                feature = features[key] = definitions[key].Feature(this)
                feature.mount?.()
            }
            feature?.update?.()
        }
    }

    on(event: string, callback: (...args: any[]) => void): VoidFunction {
        return (this.events_[event] ||= new SubscriptionManager()).add(callback)
    }

    notify(event: string, a?: any, b?: any, c?: any) {
        this.events_[event]?.notify(a, b, c)
    }
}
