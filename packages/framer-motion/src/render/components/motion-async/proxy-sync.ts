import { motion } from "../motion/proxy"

/**
 * The CommonJS build uses this file in place of `./proxy`. Code fetched
 * with `require` isn't a separate download, so there the components bundle
 * their layout and drag code and have it when they first render.
 */
export { motion }

export const preloadFeatures = () => Promise.resolve([] as void[])
