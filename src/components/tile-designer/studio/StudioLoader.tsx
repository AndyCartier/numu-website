'use client'

import dynamic from 'next/dynamic'

// Three.js only runs in the browser. The studio's code is its own chunk, never part of the public designer page.
const Studio = dynamic(() => import('./Studio'), { ssr: false, loading: () => <p className="td-note" style={{ padding: 24 }}>Loading the studio</p> })

export default function StudioLoader() {
  return <Studio />
}
