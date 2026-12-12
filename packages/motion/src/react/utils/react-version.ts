import { version } from "react"

/**
 * True with React 19 or later.
 */
export const isReact19 = () => parseInt(version) > 18
