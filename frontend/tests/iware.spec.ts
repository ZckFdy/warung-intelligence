import { test, expect } from './owner'

for (const status of [201,200]) {
  test('print only on new sale ' + status + ' and reprint without checkout', async ({page}) => {
    await page.setViewportSize({width:360,height:800})
    await page.addInitScript(() => {
      const server = {
        connect: async () => server, disconnect() {},
        getPrimaryService: async () => ({getCharacteristic: async () => ({
          writeValueWithResponse: async (chunk:Uint8Array) => {
            document.body.dataset.paper = (document.body.dataset.paper || '') + String.fromCharCode(...chunk)
          },
        })}),
      }
      Object.defineProperty(navigator,'bluetooth',{value:{
        requestDevice: async () => ({name:'IWARE ZJ-5809', gatt:server})
      }})
    })
    const product = {id:1,code:'AA',name:'Teh',quantity:4,unit:'pak',sale_price:3500}
    const receipt = {id:5,number:'PJ-5',cashier:'owner',occurred_at:'2026-12-25T03:00:00Z',
      items:[{...product,quantity:1,product_id:1,unit_price:3500,subtotal:3500}],total:3500,paid:5000,change_due:1500}
    let sales = 0
    await page.route('**/api/v1/products?*', r=>r.fulfill({json:{items:[product],total:1}}))
    await page.route('**/api/v1/sales/latest', r=>r.fulfill({json:receipt}))
    await page.route('**/api/v1/sales', r=>{ sales++; return r.fulfill({status,json:receipt}) })
    await page.goto('/#kasir')
    await page.getByText('Aktifkan cetak otomatis').click()
    await expect(page.getByText('Matikan cetak otomatis')).toBeVisible()
    await page.getByRole('button',{name:/Teh/}).click()
    await page.getByLabel('Uang tunai').fill('5000')
    await page.getByText('Bayar',{exact:true}).click()
    if(status===201) await expect(page.getByText(/Teks terkirim/)).toBeVisible()
    await expect(page.getByText('Cetak iWare',{exact:true})).toBeEnabled()
    await page.getByText('Transaksi baru').click()
    await page.getByText('Cetak ulang struk terakhir').click()
    await page.getByText('Cetak iWare',{exact:true}).click()
    await expect(page.getByText(/Teks terkirim/)).toBeVisible()
    const paper = await page.evaluate(()=>document.body.dataset.paper!)
    expect(paper.match(/PJ-5/g)).toHaveLength(status===201 ? 2 : 1)
    expect(paper.match(/SALINAN/g)).toHaveLength(1)
    expect(paper).toContain('         LISMA JAYA SRC')
    expect(paper).toContain('Kasir: Pemilik')
    expect(paper.endsWith('\n\n\n\n\n')).toBeTruthy()
    expect(sales).toBe(1)
  })
}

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
