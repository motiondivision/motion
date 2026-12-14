/**
 * Runs Motion 15's projection unit tests (./motion15) unchanged: `jest` is
 * vitest's `vi`, and the tests listed in ./unsupported.ts are skipped.
 */
import { vi } from "vitest"
import { unsupported } from "./unsupported"

const g = globalThis as any
g.jest = vi

const skipping = (name: string) => name in unsupported

const wrap = (base: any) =>
    new Proxy(base, {
        apply: (target, self, [name, ...rest]) =>
            (skipping(name) ? target.skip : target)(name, ...rest),
        get: (target, key) =>
            key === "each"
                ? (...table: any[]) =>
                      (name: string, ...rest: any[]) =>
                          (skipping(name) ? target.skip : target).each(
                              ...table
                          )(name, ...rest)
                : target[key],
    })

g.test = wrap(g.test)
g.it = wrap(g.it)
