import { useEffect, useState } from "react"

/**
 * True while the page is the user's visible tab. True on the server and
 * on the first client render.
 */
export const usePageInView = (): boolean => {
    const [isInView, setIsInView] = useState(true)

    useEffect(() => {
        const update = () => setIsInView(!document.hidden)
        update()
        document.addEventListener("visibilitychange", update)
        return () => document.removeEventListener("visibilitychange", update)
    }, [])

    return isInView
}
