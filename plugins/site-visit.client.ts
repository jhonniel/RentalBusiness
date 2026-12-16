export default defineNuxtPlugin(() => {
  const router = useRouter()

  function report(path: string) {
    if (!path || path.startsWith('/admin') || path.startsWith('/api')) {
      return
    }
    void $fetch('/api/visits', {
      method: 'POST',
      body: { path },
    }).catch(() => undefined)
  }

  report(router.currentRoute.value.path)
  router.afterEach((to) => {
    report(to.path)
  })
})
