# Third-party notices

## Inter type outlines

Inter, Copyright 2016 The Inter Project Authors, is distributed under the
[SIL Open Font License 1.1](fonts/OFL-Inter.txt). The unmodified 500 and 700
Latin WOFF sources are from [`@fontsource/inter@5.2.8`](https://www.npmjs.com/package/@fontsource/inter/v/5.2.8)
(Inter 4.001, upstream revision `66647c0bb`). `type-data.js` contains a
subset of their outlines and metrics laid out for this card. Source hashes
and the pinned extractor dependency are recorded in `extract-type.mjs`.

## Slug shader

`slug.js` is generated from [`slugWgsl` in Glyph’s Pixi3D shaders](https://github.com/pmndrs/glyph/blob/68e6eec1f8fd4ec100fc2dbc13b7880cfa3bdea2/packages/glyph/src/pixi3d/generated/shaders.ts).
The underlying [Glyph TypeGPU Slug core at `39d491d1`](https://github.com/pmndrs/glyph/tree/39d491d1cc92d6be5dce2abe17ead6b7f14cc3cb/packages/glyph/src/shaders/typegpu/slug/core)
credits [Three Flatland Slug at `2935a89f`](https://github.com/thejustinwalsh/three-flatland/tree/2935a89fcd9999e8a8b3d3b733f7f7302285cd60/packages/slug)
for the band, coverage, and eligibility functions, and
[`866f77f9`](https://github.com/thejustinwalsh/three-flatland/tree/866f77f969675eeb3d1fb19bca5bf1518fabbb4d/packages/slug)
for the stable quadratic solver. See [Glyph’s research and provenance](https://github.com/pmndrs/glyph/blob/39d491d1cc92d6be5dce2abe17ead6b7f14cc3cb/RESEARCH.md).
Three Flatland’s Slug notices also credit Eric Lengyel’s MIT-licensed
[Slug reference shaders](https://github.com/EricLengyel/Slug), the source
referenced by the root eligibility code. This demo does not incorporate the
commercial Slug library.

## MIT License

Copyright (c) 2026 Poimandres — Glyph

Copyright (c) 2026 Justin Walsh — Three Flatland Slug

Copyright (c) 2026 Eric Lengyel

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
