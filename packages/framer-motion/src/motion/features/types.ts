import type { Feature } from "motion-dom"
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
     * The methods that drive a projection node from React's commit, for
     * the MeasureLayoutShell of components that mounted before the layout
     * feature arrived.
     */
    lifecycle?: MeasureLayoutWithContext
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
    lifecycle?: HydratedFeatureDefinition["lifecycle"]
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
    lifecycle?: HydratedFeatureDefinition["lifecycle"]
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
    promise?: Promise<void>
    isLoaded?: boolean
    failedAt?: number
}

export interface FeatureLoaders {
    [name: string]: FeatureLoader
}
