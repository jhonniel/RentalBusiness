import type { AvailabilityStock } from '../../utils/availability'
import { productAssetStockByUuid, type ProductAssetStock } from '../../utils/catalog'
import {
  listActiveAssetAssignmentHolds,
  listAssetStockRows,
  listCurrentRentalHolds,
} from '../repositories/equipment.repository'
import { getSupabaseAdminClient } from '../utils/supabase'
import { hostedShopAssetUuids } from './commissioner-hosting.service'

/**
 * Equipment-asset stock for catalog and booking.
 * Uses the service-role client so public RLS cannot hide asset rows.
 * Callers must return counts or booleans only.
 */
export async function loadProductAssetStock(): Promise<Map<string, ProductAssetStock>> {
  const client = getSupabaseAdminClient()
  const [assets, holds, assignedHolds, hostedUuids] = await Promise.all([
    listAssetStockRows(client),
    listCurrentRentalHolds(client),
    listActiveAssetAssignmentHolds(client),
    hostedShopAssetUuids().catch(() => new Set<string>()),
  ])
  return productAssetStockByUuid(
    assets.filter(asset => !hostedUuids.has(asset.uuid)),
    holds,
    assignedHolds.filter(hold => !hostedUuids.has(hold.assetUuid)),
  )
}

export async function loadProductAssetStockOrNull() {
  try {
    return await loadProductAssetStock()
  }
  catch {
    return null
  }
}

export function rentableStockForProduct(
  product: {
    uuid: string
    quantity: number
    damaged_quantity: number
    maintenance_quantity: number
    lost_quantity: number
  },
  stockByProductUuid: Map<string, ProductAssetStock> | null,
): AvailabilityStock {
  const stock = stockByProductUuid?.get(product.uuid)
  if (stock && stock.assetCount > 0) {
    return {
      quantity: stock.availableStatusCount,
      damagedQuantity: 0,
      maintenanceQuantity: 0,
      lostQuantity: 0,
    }
  }

  return {
    quantity: product.quantity,
    damagedQuantity: product.damaged_quantity,
    maintenanceQuantity: product.maintenance_quantity,
    lostQuantity: product.lost_quantity,
  }
}
