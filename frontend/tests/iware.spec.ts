import { test, expect } from './owner'

for (const fail of [false,true]) {
  test('iWare BLE calibration ' + (fail ? 'stops on partial failure' : 'uses 58mm'), async ({page}) => {
    await page.setViewportSize({width:360,height:800})
    await page.addInitScript(fail => {
      const log = { chunks: [] as number[][], service:'', writer:'', closed:false, requests:0 }
      Object.assign(window,{log})
      localStorage.setItem('lismatrix.paper','48')
      const server = {
        connect: async () => server,
        disconnect() { log.closed=true },
        async getPrimaryService(id: string) {
          log.service = id
          return { async getCharacteristic(id:string) {
            log.writer = id
            return { async writeValueWithResponse(chunk:Uint8Array) {
              log.chunks.push([...chunk])
              if (fail && log.chunks.length===2) throw Error('disconnected')
            }}
          }}
        },
      }
      Object.defineProperty(navigator,'bluetooth',{value:{
        async requestDevice() { log.requests++; return {name:'IWARE ZJ-5809',gatt:server} }
      }})
    }, fail)
    await page.goto('/#status')
    await page.getByText('Uji printer thermal',{exact:true}).click()
    await expect(page.getByText('2 dari 2')).toBeVisible()
    await page.getByRole('button',{name:'Cetak iWare'}).click()
    await expect(page.getByText(fail ? /Pengiriman terputus/ : /Teks terkirim/)).toBeVisible()
    const log = await page.evaluate(()=> (window as any).log)
    expect(log.service).toContain('000018f0')
    expect(log.writer).toContain('00002af1')
    expect(log.closed).toBe(true)
    expect(log.requests).toBe(1)
    if (fail) expect(log.chunks.length).toBe(2)
    else {
      expect(log.chunks.every((b:number[])=>b.length<=20)).toBe(true)
      const output = String.fromCharCode(...log.chunks.flat())
      expect(output).toContain('BUKAN TRANSAKSI')
      expect(output).toContain('Rp3.000')
      expect(output.split('\n').every(l=>l.length<=32)).toBe(true)
      expect(output.endsWith('\n\n\n')).toBe(true)
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360)
  })
}
