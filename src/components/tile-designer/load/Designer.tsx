'use client'

import { useSyncExternalStore, type ReactNode } from 'react'
import TileDesigner from '../TileDesigner'

const never = () => () => {}

/** Direct visits get the shell on the server. The designer runs in the browser only. */
export default function Designer({ shell }: { shell: ReactNode }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false)
  return inBrowser ? <TileDesigner /> : shell
}
