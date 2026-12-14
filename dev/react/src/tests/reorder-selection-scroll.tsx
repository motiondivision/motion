import { Reorder } from "framer-motion"
import { useState } from "react"

export const App = () => {
    const [items, setItems] = useState([1, 2, 3, 4, 5])
    return (
        <div style={{ padding: 24 }}>
            <div
                id="scroller"
                style={{ width: 320, height: 320, overflowY: "auto" }}
            >
                <Reorder.Group
                    values={items}
                    onReorder={setItems}
                    style={{ margin: 0, padding: 0, listStyle: "none" }}
                >
                    {items.map((item) => (
                        <Reorder.Item
                            key={item}
                            value={item}
                            style={{
                                height: 65,
                                lineHeight: "65px",
                                paddingLeft: 12,
                                position: "relative",
                            }}
                        >
                            Item {item}
                        </Reorder.Item>
                    ))}
                </Reorder.Group>
            </div>
            <p style={{ marginTop: 100 }}>Control text outside the list</p>
        </div>
    )
}
