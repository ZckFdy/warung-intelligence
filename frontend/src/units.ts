export type Units = { unit: string; pack_barcode?: string | null; case_barcode?: string | null; pack_size?: number; case_size?: number }
export type Package = { unit: 'pak' | 'dus' | 'kg'; factor: number }

export function packages(product: Units): Package[] {
  const base = product.unit.trim().toLowerCase()
  const result: Package[] = []
  if (base === 'g' || base === 'gram') result.push({ unit: 'kg', factor: 1000 })
  if (base !== 'pak' && product.pack_size) result.push({ unit: 'pak', factor: product.pack_size })
  if (base !== 'dus' && product.case_size) result.push({ unit: 'dus', factor: product.case_size })
  return result
}

export function scannedPackage(product: Units, barcode: string) {
  if (!barcode) return
  const unit = product.pack_barcode === barcode ? 'pak' : product.case_barcode === barcode ? 'dus' : null
  return packages(product).find(p => p.unit === unit)
}
