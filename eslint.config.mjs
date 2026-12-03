import nextVitals from 'eslint-config-next/core-web-vitals'

export default [
  ...nextVitals,
  // New React Compiler recommendations flag legacy effects; keep them visible
  // as warnings during this framework migration rather than changing UI behaviour.
  { rules: { 'react-hooks/set-state-in-effect': 'warn', 'react-hooks/refs': 'warn' } },
  { ignores: ['.next/**', 'node_modules/**'] },
]
