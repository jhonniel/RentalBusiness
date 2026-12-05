/**
 * Phone-safe UModal content: centered with inset + margin auto.
 * Avoid -translate centering — open animations overwrite `transform` and pin dialogs to the top.
 */
export const MODAL_CONTENT_FIT
  = 'fixed inset-0 z-50 m-auto h-fit max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1.5rem)] w-[calc(100vw-2rem)] !translate-x-0 !translate-y-0 !top-0 !left-0 !right-0 !bottom-0 rounded-xl shadow-lg'

export const MODAL_FOOTER_SAFE
  = 'shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4'

export function modalContentFit(maxWidthClass = 'max-w-md') {
  return `${MODAL_CONTENT_FIT} ${maxWidthClass}`
}
