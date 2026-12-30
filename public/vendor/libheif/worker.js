importScripts('/vendor/libheif/libheif.js')

self.onunhandledrejection = () => self.postMessage(null)
self.onmessage = async ({ data: { file, max } }) => {
  try {
    const { HeifDecoder } = libheif()
    const images = new HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()))
    const image = images.find((item) => item.is_primary()) || images[0]
    const width = image.get_width(), height = image.get_height()
    if (width * height > max) return self.postMessage('large')
    const data = new Uint8ClampedArray(width * height * 4)
    image.display({ data, width, height }, (result) => {
      if (!result) return self.postMessage(null)
      self.postMessage({ data, width, height }, [data.buffer])
    })
  } catch {
    self.postMessage(null)
  }
}
