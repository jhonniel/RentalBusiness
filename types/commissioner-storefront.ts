import type { CatalogProduct } from '~/types/catalog'

export type CommissionerStorefront = {
  uuid: string
  referralCode: string | null
  firstName: string
  lastName: string
  items: CatalogProduct[]
}
