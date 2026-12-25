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
type Device = { name: string, gatt?: Server }
type Bluetooth = {requestDevice(options: {filters: {name:string}[], optionalServices:string[]}): Promise<Device>}
let selected: Device | undefined
let printing = false

export async function printIware(text: string) {
  const bluetooth = (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth
  if (!bluetooth?.requestDevice) return 'Bluetooth langsung tidak tersedia. Gunakan Salin atau Bagikan struk.'
  if (printing) return 'Tunggu sampai pengiriman sebelumnya selesai.'
  printing = true
  let server: Server | undefined
  let started = false
  try {
    const device = selected ?? await bluetooth.requestDevice({
      filters: [{name:model}], optionalServices:[serviceId],
    })
    if (device.name !== model || !device.gatt) return 'Pilih IWARE ZJ-5809.'
    selected = device
    server = await device.gatt.connect()
    const service = await server.getPrimaryService(serviceId)
    const writer = await service.getCharacteristic(writeId)
    // Plain printable ASCII and line feeds only. Never forward device control bytes.
    const plain = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7e\n]/gu, '?')
    const bytes = new TextEncoder().encode(plain + '\n\n\n')
    for (let offset = 0; offset < bytes.length; offset += 20) {
      started = true
      await writer.writeValueWithResponse(bytes.slice(offset, offset+20))
    }
    return 'Teks terkirim ke iWare. Periksa hasil cetak sebelum mencetak ulang.'
  } catch (error) {
    if (!selected && error instanceof DOMException && error.name === 'NotFoundError') return 'Pemilihan printer dibatalkan.'
    selected = undefined
    return started ? 'Pengiriman terputus. Periksa kertas sebelum mencoba lagi.' :
      'Printer belum tersambung. Periksa daya dan Bluetooth, lalu tutup aplikasi printer lain.'
  } finally {
    printing = false
    server?.disconnect()
  }
}
