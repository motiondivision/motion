type Handler = (...args: any[]) => any

export class SubscriptionManager<H extends Handler = Handler> {
    private s: H[] = []

    add(handler: H): VoidFunction {
        this.s.push(handler)
        return () => this.remove(handler)
    }

    remove(handler: H): void {
        const i = this.s.indexOf(handler)
        // Copy on removal, so a handler removed during notify() doesn't
        // shift the array being iterated.
        if (i > -1) (this.s = this.s.slice()).splice(i, 1)
    }

    notify(
        a?: Parameters<H>[0],
        b?: Parameters<H>[1],
        c?: Parameters<H>[2]
    ): void {
        // Handlers added during notify() wait for the next one.
        const s = this.s
        for (let i = 0, n = s.length; i < n; i++) s[i](a, b, c)
    }

    getSize(): number {
        return this.s.length
    }

    clear(): void {
        this.s = []
    }
}
