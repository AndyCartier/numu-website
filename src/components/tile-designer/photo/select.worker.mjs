import { findObject } from './findObject.mjs'

self.onmessage = ({ data: { pixels, width, height, tap, wall } }) => {
  self.postMessage(findObject(pixels, width, height, tap, wall))
}
