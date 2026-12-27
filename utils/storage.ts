export const STORAGE_BUCKETS = {
  productImages: 'product-images',
  paymentQr: 'payment-qr-images',
  maintenanceImages: 'maintenance-images',
  addonImages: 'addon-images',
  profileAvatars: 'profile-avatars',
  socialAdImages: 'social-ad-images',
  deviceLookupAdImages: 'device-lookup-ad-images',
  landingAdImages: 'landing-ad-images',
  privateDocuments: 'private-documents',
} as const

export function publicStorageUrl(supabaseUrl: string, bucket: string, storagePath: string): string {
  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${bucket}/${storagePath}`
}
