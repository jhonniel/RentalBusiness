import type { PublicRental } from '~/types/rental'
import type { PublicRegisteredDevice, PublicRentalDeviceRecord } from '~/types/registered-device'

/** Commissioner rental payload: own booking fields, never ID photos, ID readings, or device secrets. */
export function toCommissionerRental(rental: PublicRental, options?: { includeClientContact?: boolean }): PublicRental {
  return {
    ...rental,
    identity: rental.identity
      ? {
          submittedAt: rental.identity.submittedAt,
          governmentIdUrl: null,
          selfieUrl: null,
        }
      : null,
    customer: rental.customer
      ? {
          uuid: rental.customer.uuid,
          firstName: rental.customer.firstName,
          lastName: rental.customer.lastName,
          phone: rental.customer.phone,
          ...(options?.includeClientContact ? { email: rental.customer.email ?? null } : {}),
        }
      : null,
    waiver: rental.waiver
      ? {
          ...rental.waiver,
          signerEmail: null,
          signerPhone: null,
        }
      : null,
  }
}

export function toCommissionerAssignedDevice(device: PublicRegisteredDevice) {
  return {
    uuid: device.uuid,
    assetCode: device.assetCode,
    serialNumber: device.serialNumber,
    status: device.status,
    product: {
      uuid: device.product.uuid,
      name: device.product.name,
    },
    assignment: device.assignment
      ? {
          uuid: device.assignment.uuid,
          assignedAt: device.assignment.assignedAt,
        }
      : null,
  }
}

export function toCommissionerDeviceRecord(record: PublicRentalDeviceRecord) {
  return {
    uuid: record.uuid,
    deviceUuid: record.deviceUuid,
    assetCode: record.assetCode,
    productName: record.productName,
    assignedAt: record.assignedAt,
    releasedAt: record.releasedAt,
  }
}
