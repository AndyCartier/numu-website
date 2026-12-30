import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('@/')) spec = new URL(`../../${spec.slice(2)}`, import.meta.url).href
    if (spec.startsWith('file:') || spec.startsWith('.')) {
      try { return next(`${spec}.ts`, ctx) } catch { /* use normal resolution */ }
    }
    return next(spec, ctx)
  },
  load(url, ctx, next) {
    if (!url.endsWith('.tsx')) return next(url, ctx)
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
    })
    return { format: 'module', source: outputText, shortCircuit: true }
  },
})

const { FeelSlider } = await import('./controls.tsx')

function slider(props = {}) {
  return renderToStaticMarkup(createElement(FeelSlider, {
    label: 'Depth', left: 'Whisper', right: 'Bold', value: 0.5, onChange() {}, ...props,
  }))
}

test('continuous sliders announce their numeric value and feel description', () => {
  assert.match(slider(), /aria-valuetext="50%, Middle"/)
  assert.match(slider({ value: 0.1 }), /aria-valuetext="10%, Whisper"/)
  assert.match(slider({ value: 0.9 }), /aria-valuetext="90%, Bold"/)
})

test('stepped sliders keep their stop announcement', () => {
  assert.match(slider({ stops: 3 }), /aria-valuetext="2 \/ 3"/)
})
