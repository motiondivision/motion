import { GroupAnimation } from "./GroupAnimation"
import { AnimationPlaybackControlsWithThen } from "./types"

export class GroupAnimationWithThen
    extends GroupAnimation
    implements AnimationPlaybackControlsWithThen
{
    then(onResolve?: VoidFunction, onReject?: VoidFunction) {
        return this.finished.then(() => onResolve?.(), onReject)
    }
}
