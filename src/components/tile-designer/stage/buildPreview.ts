import { builderField } from '@/lib/tile-designer/builder'
import type { Preview } from './build.worker'
import { paint, reliefPicture } from './drawPicture'

// Keep one request in flight and replace the waiting request on each edit.
export function buildPreview(root: HTMLDialogElement) {
  let worker: Worker | undefined
  let pending: Preview | undefined, current: Preview | undefined
  let busy = false, frame = 0, timer = 0

  function show(images: ImageData[]) {
    root.querySelectorAll<HTMLCanvasElement>('[data-repeat]').forEach(canvas => paint(canvas, images[0]))
    if (!pending) root.querySelectorAll<HTMLCanvasElement>('[data-build-option] canvas').forEach((canvas, i) => {
      if (images[i + 1]) paint(canvas, images[i + 1])
    })
  }
  function schedule() {
    if (!busy && !frame && pending) frame = requestAnimationFrame(render)
  }
  function render() {
    frame = 0
    if (!pending) return
    const job = pending
    pending = undefined
    if (worker) {
      current = job
      busy = true
      worker.postMessage(job)
    } else {
      show(job.recipes.map((recipe, i) => reliefPicture(builderField(recipe, job.size), job.size, i ? 7 : 4)))
    }
  }
  try {
    worker = new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<ImageData[]>) => {
      busy = false
      current = undefined
      show(data)
      schedule()
    }
    worker.onerror = () => {
      worker?.terminate()
      worker = undefined
      pending ??= current
      current = undefined
      busy = false
      schedule()
    }
  } catch { worker = undefined }

  return {
    update(job: Preview) {
      window.clearTimeout(timer)
      pending = { ...job, recipes: [job.recipes[0]], final: false }
      schedule()
      timer = window.setTimeout(() => { pending = job; schedule() }, 100)
    },
    stop() {
      worker?.terminate()
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    },
  }
}
