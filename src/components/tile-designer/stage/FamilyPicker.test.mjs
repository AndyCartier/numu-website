import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('@/')) spec = new URL('../../../' + spec.slice(2), import.meta.url).href
    if (spec.startsWith('file:') || spec.startsWith('.')) {
      try { return next(spec + '.ts', ctx) } catch { /* use normal resolution */ }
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

const { FamilyPicker } = await import('./FamilyPicker.tsx')
const { getFamily, PICKER_FAMILIES } = await import('../../../lib/tile-designer/families.ts')
const groups = {
  Calm: ['pillow', 'terrace', 'drops', 'whirl', 'petals', 'craters'],
  Lines: ['fluted', 'arc', 'quarter', 'dunes', 'grain', 'river', 'labyrinth'],
  Cells: ['cell', 'voronoi', 'coffer', 'dots', 'pebbles'],
  Woven: ['weave', 'bricks', 'herringbone', 'rings', 'blocks'],
}

function picker(value) {
  return renderToStaticMarkup(createElement(FamilyPicker, { value, onChange() {} }))
}

test('each shape opens its tab with a named radio and relief canvas for each group member', () => {
  for (const [label, ids] of Object.entries(groups)) {
    for (const value of ids) {
      const html = picker(value)
      const tabs = [...html.matchAll(/role="tab"([^>]*)>([^<]+)</g)]
      assert.deepEqual(tabs.map(tab => tab[2]), Object.keys(groups))
      assert.deepEqual(tabs.filter(tab => tab[1].includes('aria-selected="true"')).map(tab => tab[2]), [label])
      assert.match(html, /role="radiogroup"/)
      assert.doesNotMatch(html, /<svg/)
      const radios = [...html.matchAll(/role="radio"([^>]*)><canvas [^>]*data-pattern="([^"]+)"[^>]*><\/canvas><span>([^<]+)</g)]
      assert.deepEqual(radios.map(r => r[2]), ids)
      for (const [, attrs, id, name] of radios) {
        assert.equal(name, getFamily(id).name)
        assert.equal(attrs.includes('aria-checked="true"'), id === value)
        assert.equal(attrs.includes('tabindex="0"'), id === value)
      }
    }
  }
})

test('Tilted crosses is named on saved designs but absent from both pickers', () => {
  const html = picker('crosses')
  assert.match(html, /Tilted crosses/)
  assert.doesNotMatch(html, /data-pattern="crosses"|aria-checked="true"/)
  assert.deepEqual(PICKER_FAMILIES.map(f => f.id).sort(), Object.values(groups).flat().sort())
})
