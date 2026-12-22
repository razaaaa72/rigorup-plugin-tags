`katex.cjs` is the unmodified `dist/katex.min.js` bundle from KaTeX 0.18.3. It is included locally so the plugin can validate expressions in marketplace installs without an npm install step. `LICENSE.katex` contains the upstream license.

When updating KaTeX, replace the bundle and update the renderer-version assertion in `server/test/runtime-packaging.test.js`.
