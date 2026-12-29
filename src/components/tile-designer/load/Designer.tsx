'use client'

import { useSyncExternalStore, type ReactNode } from 'react'
import TileDesigner from '../TileDesigner'

const never = () => () => {}

/** The designer runs in the browser only. The server renders the shell, and with it the links that fetch the designer's
 *  code together with the page's own scripts instead of after them. */
export default function Designer({ shell }: { shell: ReactNode }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false)
  return inBrowser ? <TileDesigner /> : shell
}
