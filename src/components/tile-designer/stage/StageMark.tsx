import { markColour } from '../watermark'

/** The live mark shares the study label's opaque backing at every magnification. */
export default function StageMark() {
  return <span className="td-mark" aria-hidden="true" style={{ backgroundColor: markColour(20) }} />
}
