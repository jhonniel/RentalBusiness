export interface NavItem {
  label: string
  to?: string
  icon: string
  enabled: boolean
  authRequired?: boolean
}

export const publicNavItems: NavItem[] = [
  { label: 'Rent', to: '/products', icon: 'i-lucide-camera', enabled: true },
  { label: 'How it Works', to: '/#how-it-works', icon: 'i-lucide-list-checks', enabled: true },
  { label: 'My Bookings', to: '/my-rentals', icon: 'i-lucide-clipboard-list', enabled: true, authRequired: true },
  { label: 'About', to: '/about', icon: 'i-lucide-info', enabled: true },
]

export const customerNavItems: NavItem[] = [
  { label: 'Dashboard', to: '/dashboard', icon: 'i-lucide-layout-dashboard', enabled: true },
  { label: 'My rentals', to: '/my-rentals', icon: 'i-lucide-clipboard-list', enabled: true },
  { label: 'Notifications', to: '/notifications', icon: 'i-lucide-bell', enabled: true },
  { label: 'Profile', to: '/profile', icon: 'i-lucide-user', enabled: true },
]

export function accountNavItems(role?: string | null): NavItem[] {
  if (role === 'commissioner') {
    return customerNavItems.map(item => item.to === '/dashboard'
      ? { ...item, to: '/commissioner' }
      : item)
  }
  return customerNavItems
}

export const adminNavItems: NavItem[] = [
  { label: 'Dashboard', to: '/admin', icon: 'i-lucide-layout-dashboard', enabled: true },
  { label: 'Rentals', to: '/admin/rentals', icon: 'i-lucide-clipboard-list', enabled: true },
  { label: 'Calendar', to: '/admin/calendar', icon: 'i-lucide-calendar', enabled: true },
  { label: 'Products', to: '/admin/products', icon: 'i-lucide-package', enabled: true },
  { label: 'Registered Devices', to: '/admin/registered-devices', icon: 'i-lucide-qr-code', enabled: true },
  { label: 'Add-ons', to: '/admin/addons', icon: 'i-lucide-puzzle', enabled: true },
  { label: 'Inventory', to: '/admin/inventory', icon: 'i-lucide-boxes', enabled: true },
  { label: 'Customers', to: '/admin/customers', icon: 'i-lucide-users', enabled: true },
  { label: 'Feedback', to: '/admin/feedback', icon: 'i-lucide-star', enabled: true },
  { label: 'Commissioners', to: '/admin/commissioners', icon: 'i-lucide-hand-coins', enabled: true },
  { label: 'Payments', to: '/admin/payments', icon: 'i-lucide-credit-card', enabled: true },
  { label: 'Price history', to: '/admin/price-history', icon: 'i-lucide-history', enabled: true },
  { label: 'Give Aways', to: '/admin/giveaways', icon: 'i-lucide-gift', enabled: true },
  { label: 'Referrals', to: '/admin/referrals', icon: 'i-lucide-user-plus', enabled: true },
  { label: 'Vouchers', to: '/admin/vouchers', icon: 'i-lucide-ticket', enabled: true },
  { label: 'Sales', to: '/admin/sales', icon: 'i-lucide-trending-up', enabled: true },
  { label: 'Expenses', to: '/admin/expenses', icon: 'i-lucide-wallet', enabled: true },
  { label: 'Recurring Expenses', to: '/admin/expenses/recurring', icon: 'i-lucide-repeat', enabled: true },
  { label: 'Reports', to: '/admin/reports', icon: 'i-lucide-bar-chart-3', enabled: true },
  { label: 'Goal', to: '/admin/goal', icon: 'i-lucide-target', enabled: true },
  { label: 'Notifications', to: '/notifications', icon: 'i-lucide-bell', enabled: true },
  { label: 'Waivers', to: '/admin/waivers', icon: 'i-lucide-file-pen-line', enabled: true },
  { label: 'FAQs', to: '/admin/faqs', icon: 'i-lucide-circle-help', enabled: true },
  { label: 'Settings', to: '/admin/settings', icon: 'i-lucide-settings', enabled: true },
  { label: 'System Health', to: '/admin/system-health', icon: 'i-lucide-activity', enabled: true },
  { label: 'Social Media', to: '/admin/social-media', icon: 'i-lucide-share-2', enabled: true },
  { label: 'Advertise', to: '/admin/advertise', icon: 'i-lucide-megaphone', enabled: true },
  { label: 'Account', to: '/admin/account', icon: 'i-lucide-user-cog', enabled: true },
  { label: 'Audit Logs', to: '/admin/audit-logs', icon: 'i-lucide-scroll-text', enabled: true },
]

export function isAdminNavActive(path: string, to?: string) {
  if (!to) {
    return false
  }

  if (to === '/admin') {
    return path === '/admin'
  }

  if (path === to) {
    return true
  }

  const moreSpecific = adminNavItems.some(item =>
    item.to
    && item.to.length > to.length
    && (path === item.to || path.startsWith(`${item.to}/`)),
  )

  return !moreSpecific && path.startsWith(`${to}/`)
}
