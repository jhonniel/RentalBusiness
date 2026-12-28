const sessionClients = new WeakSet<object>()

/** Marks a visitor or customer client, which cannot read internal columns. */
export function markSessionClient<T extends object>(client: T): T {
  sessionClients.add(client)
  return client
}

export function isSessionClient(client: object) {
  return sessionClients.has(client)
}
