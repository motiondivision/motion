import type { BindAccelerated, Feature } from "motion-dom"
import { CreateVisualElement } from "../../render/types"
import { MotionProps } from "../types"
import type {
    MeasureLayout,
    MeasureLayoutWithContext,
} from "./layout/MeasureLayout"

interface FeatureClass<Props = unknown> {
    new (props: Props): Feature<Props>
}

export interface HydratedFeatureDefinition {
    isEnabled: (props: MotionProps) => boolean
    Feature: FeatureClass<unknown>
    ProjectionNode?: any
    MeasureLayout?: typeof MeasureLayout

    /**
     * The class whose methods drive a projection node from React's commit.
     * The MeasureLayoutShell of a component that mounted before the layout
     * feature arrived runs them as its own.
     */
    Lifecycle?: typeof MeasureLayoutWithContext

    /**
     * Fetches what plays a transform that follows a timeline, like a `y`
     * from useScroll, on the element's transform animation.
     */
    loadTransformBinder?: () => Promise<BindAccelerated>
}

export interface HydratedFeatureDefinitions {
    animation?: HydratedFeatureDefinition
    exit?: HydratedFeatureDefinition
    drag?: HydratedFeatureDefinition
    tap?: HydratedFeatureDefinition
    focus?: HydratedFeatureDefinition
    hover?: HydratedFeatureDefinition
    pan?: HydratedFeatureDefinition
    inView?: HydratedFeatureDefinition
    layout?: HydratedFeatureDefinition
    pinch?: HydratedFeatureDefinition
}

export interface FeatureDefinition {
    isEnabled: HydratedFeatureDefinition["isEnabled"]
    Feature?: HydratedFeatureDefinition["Feature"]
    ProjectionNode?: HydratedFeatureDefinition["ProjectionNode"]
    MeasureLayout?: HydratedFeatureDefinition["MeasureLayout"]
    Lifecycle?: HydratedFeatureDefinition["Lifecycle"]
    loadTransformBinder?: HydratedFeatureDefinition["loadTransformBinder"]
}

export type FeatureDefinitions = {
    [K in keyof HydratedFeatureDefinitions]: FeatureDefinition
}

export interface FeaturePackage {
    /**
     * Features outside the default set (like pinch) say when they're
     * enabled themselves.
     */
    isEnabled?: HydratedFeatureDefinition["isEnabled"]
    Feature?: HydratedFeatureDefinition["Feature"]
    ProjectionNode?: HydratedFeatureDefinition["ProjectionNode"]
    MeasureLayout?: HydratedFeatureDefinition["MeasureLayout"]
    Lifecycle?: HydratedFeatureDefinition["Lifecycle"]
    loadTransformBinder?: HydratedFeatureDefinition["loadTransformBinder"]
}

export type FeaturePackages = {
    [K in keyof HydratedFeatureDefinitions]: FeaturePackage
}

export interface FeatureBundle extends FeaturePackages {
    renderer: CreateVisualElement
}

export type LazyFeatureBundle = () => Promise<FeatureBundle>

/**
 * A feature package that's fetched the first time a component's props
 * enable one of the features in `keys`.
 */
export interface FeatureLoader {
    keys: Array<keyof HydratedFeatureDefinitions>
    load: () => Promise<FeaturePackages>
    /**
     * Runs while the features are fetched. The returned function is called
     * once components have taken them up.
     */
    whileLoading?: () => VoidFunction
    promise?: Promise<void>
    isLoaded?: boolean
    failedAt?: number
}

export interface FeatureLoaders {
    [name: string]: FeatureLoader
}
