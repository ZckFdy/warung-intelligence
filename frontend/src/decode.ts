import { BarcodeFormat, BinaryBitmap, DecodeHintType, HybridBinarizer, MultiFormatReader, RGBLuminanceSource } from '@zxing/library'

export function decoder() {
  const reader = new MultiFormatReader()
  reader.setHints(new Map([[DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.CODE_128, BarcodeFormat.ITF,
  ]]]))
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  let gray = new Uint8ClampedArray(0)
  return (video: HTMLVideoElement) => {
    const width = Math.min(video.videoWidth, 1280)
    const height = Math.min(video.videoHeight, 240)
    if (!width || !height || video.readyState < 2) return
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    ctx.drawImage(video, 0, (video.videoHeight - height) / 2, video.videoWidth, height, 0, 0, width, height)
    const pixels = ctx.getImageData(0, 0, width, height).data
    if (gray.length !== width * height) gray = new Uint8ClampedArray(width * height)
    for (let i = 0; i < gray.length; i++) {
      const j = 4 * i
      gray[i] = (pixels[j] + pixels[j + 1] * 2 + pixels[j + 2]) / 4
    }
    const image = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(gray, width, height)))
    try { return reader.decodeWithState(image).getText() }
    catch { return undefined }
  }
}
