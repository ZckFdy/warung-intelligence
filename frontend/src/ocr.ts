import { createWorker, PSM } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import model from '@tesseract.js-data/ind/4.0.0_best_int/ind.traineddata.gz?url'

export async function recognize(file: File, signal: AbortSignal) {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height))
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  signal.throwIfAborted()
  const langPath = new URL('.', new URL(model, window.location.href)).href
  const worker = await createWorker('ind', 1, {
    workerPath, corePath, langPath, cacheMethod:'none', workerBlobURL:false,
  })
  const stop = () => { void worker.terminate() }
  signal.addEventListener('abort', stop)
  try {
    signal.throwIfAborted()
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK })
    return (await worker.recognize(canvas)).data.text
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}
