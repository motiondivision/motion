import type { PointerEvent as ReactPointerEvent } from "react"
import type { DragControlsState } from "../../gestures/drag/controls"
import { useConstant } from "../utils/use-constant"

export interface DragControlsOptions {
    /** Centre the element under the pointer when the drag starts. */
    snapToCursor?: boolean
    /** Px the pointer must move before the drag starts, default 3. */
    distanceThreshold?: number
}

/**
 * Starts, stops and cancels the drags of the components it's passed to
 * as their `dragControls` prop.
 */
export class DragControls<_T = any> {
    controls_ = new Set<DragControlsState>()

    /**
     * Links a component's drag. Returns a function that unlinks it.
     */
    subscribe_(controls: DragControlsState) {
        this.controls_.add(controls)
        return () => this.controls_.delete(controls)
    }

    /**
     * Starts a drag from a `pointerdown` event, on any element.
     */
    start(
        event: ReactPointerEvent | PointerEvent,
        options: DragControlsOptions = {}
    ) {
        this.controls_.forEach((controls) =>
            controls.start_(
                ((event as ReactPointerEvent).nativeEvent || event) as any,
                options.snapToCursor,
                options.distanceThreshold
            )
        )
    }

    /** Ends the drags as if the pointer lifted. */
    stop() {
        this.controls_.forEach((controls) => controls.end_())
    }

    /** Ends the drags without `onDragEnd` or a release animation. */
    cancel() {
        this.controls_.forEach((controls) => controls.stop_())
    }
}

/**
 * Makes a `DragControls`, to start a component's drag from other
 * elements: pass it as the component's `dragControls` prop.
 */
export const useDragControls = () => useConstant(() => new DragControls())
