export default defineAppConfig({
  ui: {
    colors: {
      primary: 'lumen',
      neutral: 'stone',
    },
    button: {
      slots: {
        base: 'max-sm:min-h-11',
      },
      variants: {
        square: {
          true: {
            base: 'max-sm:min-w-11 max-sm:justify-center',
          },
        },
      },
      defaultVariants: {
        color: 'primary',
      },
    },
    input: {
      slots: {
        base: 'max-sm:min-h-11 max-sm:text-base',
      },
    },
    select: {
      slots: {
        base: 'max-sm:min-h-11 max-sm:text-base',
      },
    },
    selectMenu: {
      slots: {
        base: 'max-sm:min-h-11 max-sm:text-base',
      },
    },
    inputNumber: {
      slots: {
        base: 'max-sm:min-h-11 max-sm:text-base',
      },
    },
    textarea: {
      slots: {
        base: 'max-sm:text-base',
      },
    },
    modal: {
      // Disable scale transition — it overwrites transform and breaks -translate centering.
      defaultVariants: {
        transition: false,
      },
      slots: {
        // All non-fullscreen modals: center with inset + m-auto so they fit on phones.
        content: 'inset-0 m-auto h-fit max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1.5rem)] w-[calc(100%-1.5rem)] sm:w-full !translate-x-0 !translate-y-0 !top-0 !left-0 !right-0 !bottom-0 rounded-xl',
        header: 'shrink-0 items-start pe-12',
        wrapper: 'min-w-0',
        body: 'min-h-0 overflow-y-auto overscroll-contain',
        footer: 'shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-4',
        title: 'text-pretty',
        description: 'text-pretty',
      },
      variants: {
        fullscreen: {
          true: {
            content: 'inset-0 m-0 h-full max-h-none w-full max-w-none translate-x-0 translate-y-0 rounded-none',
          },
        },
      },
    },
    slideover: {
      slots: {
        header: 'shrink-0 items-start pe-12',
        wrapper: 'min-w-0',
        body: 'min-h-0 overscroll-contain',
        footer: 'shrink-0',
        title: 'text-pretty',
        description: 'text-pretty',
      },
    },
    popover: {
      slots: {
        content: 'max-sm:max-h-[min(24rem,calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1.5rem))] max-sm:overflow-y-auto',
      },
    },
    container: {
      base: 'w-full max-w-none mx-auto px-4 sm:px-6 lg:px-8',
    },
  },
})
