// GATT service and write characteristic observed on the shop's ZJ-5809.
const serviceId = '000018f0-0000-1000-8000-00805f9b34fb'
const writeId = '00002af1-0000-1000-8000-00805f9b34fb'
const model = 'IWARE ZJ-5809'

type Writer = { writeValueWithResponse(data: Uint8Array): Promise<void> }
type Server = {
  connect(): Promise<Server>
  disconnect(): void
  getPrimaryService(id: string): Promise<{getCharacteristic(id: string): Promise<Writer>}>
}
type Device = { name: string, gatt?: Server, addEventListener?: (type:string, fn:()=>void) => void }
type Bluetooth = {requestDevice(options: {filters: {name:string}[], optionalServices:string[]}): Promise<Device>}
let selected: Device | undefined
let printing = false

let automatic: Server | undefined
let epoch = 0
const notify = () => window.dispatchEvent(new Event('iware-change'))
export const isAutomatic = () => !!automatic
export const isPrinting = () => printing

export function releaseIware() {
  epoch++
  const previous = automatic
  automatic = undefined
  selected = undefined
  previous?.disconnect()
  notify()
}

export async function enableIware() {
  const bluetooth = (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth
  if (!bluetooth?.requestDevice) throw new Error('Bluetooth unavailable')
  if (printing || automatic) throw new Error('Printer busy')
  const attempt = ++epoch
  const device = await bluetooth.requestDevice({filters:[{name:model}], optionalServices:[serviceId]})
  if (attempt !== epoch || device.name !== model || !device.gatt) throw new Error('Printer not selected')
  const server = await device.gatt.connect()
  try {
    const service = await server.getPrimaryService(serviceId)
    await service.getCharacteristic(writeId)
    if (attempt !== epoch) throw new Error('Session ended')
    device.addEventListener?.('gattserverdisconnected', () => {
      if (epoch === attempt) releaseIware()
    })
    selected = device
    automatic = server
    notify()
  } catch (error) {
    server.disconnect()
    throw error
  }
}

export async function printIware(text: string, feed = 5, auto = false) {
  if (auto && !automatic) return 'Printer terputus. Cetak manual jika diperlukan.'
  const bluetooth = (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth
  if (!bluetooth?.requestDevice) return 'Bluetooth langsung tidak tersedia. Gunakan Salin atau Bagikan struk.'
  if (printing) return 'Tunggu sampai pengiriman sebelumnya selesai.'
  printing = true
  notify()
  let server: Server | undefined
  let started = false
  try {
    const device = selected ?? await bluetooth.requestDevice({
      filters: [{name:model}], optionalServices:[serviceId],
    })
    if (device.name !== model || !device.gatt) return 'Pilih IWARE ZJ-5809.'
    selected = device
    server = automatic ?? await device.gatt.connect()
    const service = await server.getPrimaryService(serviceId)
    const writer = await service.getCharacteristic(writeId)
    // Plain printable ASCII and line feeds only. Never forward device control bytes.
    const plain = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7e\n]/gu, '?')
    const bytes = new TextEncoder().encode(plain + '\n'.repeat(feed))
    for (let offset = 0; offset < bytes.length; offset += 20) {
      started = true
      await writer.writeValueWithResponse(bytes.slice(offset, offset+20))
    }
    return 'Teks terkirim ke iWare. Periksa hasil cetak sebelum mencetak ulang.'
  } catch (error) {
    if (!selected && error instanceof DOMException && error.name === 'NotFoundError') return 'Pemilihan printer dibatalkan.'
    releaseIware()
    return started ? 'Pengiriman terputus. Periksa kertas sebelum mencoba lagi.' :
      'Printer belum tersambung. Periksa daya dan Bluetooth, lalu tutup aplikasi printer lain.'
  } finally {
    printing = false
    if (server !== automatic) server?.disconnect()
    notify()
  }
}
