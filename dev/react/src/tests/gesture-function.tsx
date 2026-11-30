import { animate, motion, stagger } from "framer-motion"

const items = ["Inbox", "Drafts", "Archive"]

const itemStyle = {
    display: "flex",
    alignItems: "center",
    gap: 12,
    width: 240,
    padding: 16,
    margin: 8,
    borderRadius: 8,
    background: "#eee",
    listStyle: "none",
}

/**
 * whileHover as a function: it runs in a scope rooted at the list item,
 * so ".icon" and ".label" resolve within it. When the hover ends, each
 * value it animated returns: the icon (a motion component) to its
 * animate prop, the label (a plain element) to where it started.
 *
 * whileTap animates the icon further. Releasing while still hovering
 * returns it to the hover value, not to its base.
 */
export const App = () => (
    <ul style={{ padding: 100 }}>
        {items.map((label, i) => (
            <motion.li
                key={label}
                id={`item-${i}`}
                style={itemStyle}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{
                    type: "spring",
                    visualDuration: 0.3,
                    bounce: 0.2,
                }}
                whileHover={() => {
                    animate(
                        ".icon, .label",
                        { x: 10, scale: 1.1 },
                        { delay: stagger(0.08) }
                    )
                    animate(".icon", { rotate: 90 })
                }}
                whileTap={() => {
                    animate(".icon", { scale: 0.8 }, { duration: 0.1 })
                }}
            >
                <motion.span
                    className="icon"
                    initial={{ rotate: -45 }}
                    animate={{ rotate: 0 }}
                    style={{
                        display: "block",
                        width: 24,
                        height: 24,
                        backgroundColor: "#0cf",
                    }}
                />
                <span className="label" style={{ display: "block" }}>
                    {label}
                </span>
            </motion.li>
        ))}
    </ul>
)
