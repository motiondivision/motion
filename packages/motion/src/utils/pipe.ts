const combine = (a: Function, b: Function) => (v: any) => b(a(v))

export const pipe = (...fns: Function[]): ((v?: any) => any) =>
    fns.reduce(combine as any, (v: any) => v) as any
