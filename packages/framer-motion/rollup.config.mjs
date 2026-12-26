import alias from "@rollup/plugin-alias"
import resolve from "@rollup/plugin-node-resolve"
import replace from "@rollup/plugin-replace"
import sourcemaps from "rollup-plugin-sourcemaps"
import terser from "@rollup/plugin-terser"
import path from "node:path"
import dts from "rollup-plugin-dts"
import preserveDirectives from "rollup-plugin-preserve-directives"
import { fileURLToPath } from 'url'
import pkg from "./package.json" with { type: "json" }
import tsconfig from "./tsconfig.json" with { type: "json" }

const config = {
    input: "lib/index.js",
}

export const replaceSettings = (env) => {
    const replaceConfig = env
        ? {
              "process.env.NODE_ENV": JSON.stringify(env),
              preventAssignment: false,
          }
        : {
              preventAssignment: false,
          }

    return replace(replaceConfig)
}

const external = [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.peerDependencies || {}),
    ...Object.keys(pkg.optionalDependencies || {}),
    "react/jsx-runtime",
    "remix/component",
]

const pureClass = {
    transform(code) {
        // Replace TS emitted @class function annotations with PURE so terser
        // can remove them
        return code.replace(/\/\*\* @class \*\//g, "/*@__PURE__*/")
    },
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const shimReactJSXRuntimePlugin = alias({
    entries: [
        { find: 'react/jsx-runtime', replacement: path.resolve(__dirname, '../../dev/inc/jsxRuntimeShim.js') }
    ]
});

const umd = Object.assign({}, config, {
    output: {
        file: `dist/${pkg.name}.dev.js`,
        format: "umd",
        // A UMD bundle is one file, so code fetched later is part of it.
        inlineDynamicImports: true,
        name: "Motion",
        exports: "named",
        globals: { react: "React", "react/jsx-runtime": "jsxRuntime" },
    },
    external: ["react", "react-dom"],
    plugins: [resolve(), replaceSettings("development"), shimReactJSXRuntimePlugin],
    onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE') {
            return
        }
        warn(warning)
    }
})

function createUmd(input, file) {
    return Object.assign({}, umd, {
        input,
        output: Object.assign({}, umd.output, {
            file
        }),
        plugins: [
            resolve(),
            replaceSettings("production"),
            pureClass,
            shimReactJSXRuntimePlugin,
            terser({ output: { comments: false } }),
        ],
        onwarn(warning, warn) {
            if (warning.code === 'MODULE_LEVEL_DIRECTIVE') {
                return
            }
            warn(warning)
        }
    })
}

const umdProd = Object.assign({}, umd, {
    output: Object.assign({}, umd.output, {
        file: `dist/${pkg.name}.js`,
    }),
    plugins: [
        resolve(),
        replaceSettings("production"),
        pureClass,
        shimReactJSXRuntimePlugin,
        terser({ output: { comments: false } }),
    ],
    onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE') {
            return
        }
        warn(warning)
    }
})

const umdMiniProd = createUmd("lib/mini.js", `dist/mini.js`)
const umdDomProd = createUmd("lib/dom.js", `dist/dom.js`)
const umdDomMiniProd = createUmd("lib/dom-mini.js", `dist/dom-mini.js`)

/**
 * CommonJS can't fetch code as a separate download, so its `motion`
 * components bundle their layout and drag code. Fetching it would only
 * make them arrive late.
 */
const bundledFeatures = {
    name: "bundled-features",
    async resolveId(source, importer, options) {
        const resolved = await this.resolve(source, importer, {
            ...options,
            skipSelf: true,
        })
        return resolved?.id.endsWith("motion-async/proxy.js")
            ? resolved.id.replace(/proxy\.js$/, "proxy-sync.js")
            : resolved
    },
}

const cjs = Object.assign({}, config, {
    /**
     * `lib/m.js` is bundled here alongside `lib/index.js` so that the React
     * contexts (LazyContext, MotionContext, etc.) are emitted in a shared
     * chunk and not duplicated across the two CJS entry points. Without this,
     * `<LazyMotion>` from the main entry can't communicate with `<m.div>`
     * from the `/m` subpath because each CJS bundle would have its own
     * `createContext()` instance. See issue #3091.
     */
    input: ["lib/index.js", "lib/client.js", "lib/m.js", "lib/async.js", "lib/async-client.js"],
    output: {
        entryFileNames: `[name].js`,
        dir: "dist/cjs",
        format: "cjs",
        exports: "named",
        esModule: true,
        sourcemap: true,
    },
    plugins: [bundledFeatures, resolve(), replaceSettings(), sourcemaps()],
    external,
    onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE') {
            return
        }
        warn(warning)
    }
})

/**
 * Bundle separately so bundles don't share common modules
 */
const cjsAnimateView = Object.assign({}, cjs, { input: "lib/animate-view.js" })
const cjsDebug = Object.assign({}, cjs, { input : "lib/debug.js" })
const cjsDom = Object.assign({}, cjs, { input : "lib/dom.js" })
const cjsMini = Object.assign({}, cjs, { input : "lib/mini.js" })
const cjsDomMini = Object.assign({}, cjs, { input : "lib/dom-mini.js" })
const cjsRemix = Object.assign({}, cjs, { input : "lib/remix.js" })

export const es = Object.assign({}, config, {
    input: ["lib/index.js", "lib/mini.js", "lib/debug.js", "lib/dom.js", "lib/dom-mini.js", "lib/client.js", "lib/m.js", "lib/async.js", "lib/async-client.js","lib/projection.js", "lib/animate-view.js", "lib/remix.js"],
    output: {
        entryFileNames: "[name].mjs",
        format: "es",
        exports: "named",
        preserveModules: true,
        dir: "dist/es",
        sourcemap: true,
    },
    plugins: [resolve(), replaceSettings(), preserveDirectives(), sourcemaps()],
    external,
    onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE') {
            return
        }
        warn(warning)
    }
})

const typePlugins = [dts({compilerOptions: {...tsconfig, baseUrl:"types"}})]

function createTypes(input, file) {
    return {
        input,
        output: {
            format: "es",
            file: file,
        },
        plugins: typePlugins,
    }
}

const animateViewTypes = createTypes("types/animate-view.d.ts", "dist/animate-view.d.ts")
const indexTypes = createTypes("types/index.d.ts", "dist/index.d.ts")
const clientTypes = createTypes("types/client.d.ts", "dist/client.d.ts")
const miniTypes = createTypes("types/mini.d.ts", "dist/mini.d.ts")
const debugTypes = createTypes("types/debug.d.ts", "dist/debug.d.ts")
const animateTypes = createTypes("types/dom.d.ts", "dist/dom.d.ts")
const animateMiniTypes = createTypes("types/dom-mini.d.ts", "dist/dom-mini.d.ts")
const mTypes = createTypes("types/m.d.ts", "dist/m.d.ts")
const asyncClientTypes = createTypes("types/async-client.d.ts", "dist/async-client.d.ts")
const asyncTypes = createTypes("types/async.d.ts", "dist/async.d.ts")
const projectionTypes = createTypes("types/projection.d.ts", "dist/projection.d.ts")
const remixTypes = createTypes("types/remix.d.ts", "dist/remix.d.ts")

export default [
    umd,
    umdProd,
    umdMiniProd,
    umdDomProd,
    umdDomMiniProd,
    cjs,
    cjsDebug,
    cjsAnimateView,
    cjsMini,
    cjsDom,
    cjsDomMini,
    cjsRemix,
    es,
    animateViewTypes,
    indexTypes,
    clientTypes,
    debugTypes,
    mTypes,
    asyncClientTypes,
    asyncTypes,
    miniTypes,
    animateTypes,
    animateMiniTypes,
    projectionTypes,
    remixTypes,
]
