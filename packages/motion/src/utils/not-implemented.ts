/**
 * Scaffold placeholders. Each work package replaces the stubs it owns; the
 * size pass deletes this file once nothing imports it.
 */
export const notImplemented = (name: string): never => {
    throw new Error(`motion: ${name} is not implemented yet`)
}

export const stub =
    (name: string): any =>
    () =>
        notImplemented(name)
