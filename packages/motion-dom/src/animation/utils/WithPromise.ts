export class WithPromise {
    /**
     * The promise and its resolver are only created when `finished` is
     * first read. Most animations are never awaited, so this saves a
     * Promise allocation per value animation.
     */
    private promise_?: Promise<void>

    private resolve_?: VoidFunction

    private isResolved_ = false

    get finished() {
        return (this.promise_ ||= this.isResolved_
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                  this.resolve_ = resolve
              }))
    }

    /** @internal */
    updateFinished_() {
        this.promise_ = this.resolve_ = undefined
        this.isResolved_ = false
    }

    /** @internal */
    notifyFinished_() {
        this.isResolved_ = true
        this.resolve_?.()
    }

    /**
     * Allows the animation to be awaited.
     *
     * @deprecated Use `finished` instead.
     */
    then(onResolve: VoidFunction, onReject?: VoidFunction) {
        return this.finished.then(onResolve, onReject)
    }
}
