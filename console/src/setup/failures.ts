// Why signing in or connecting a service did not work. The codes come in the address.
const failures: Record<string, string> = {
  not_allowed: 'Your account is not allowed here. Ask whoever runs this gateway.', suspended: 'Your account is suspended here.', email_not_verified: 'The sign-in service did not confirm your email address.',
  account_exists: 'This address already has an account here that signs in another way. Sign in that way, then connect this service on your own page.', other_account: 'That account has another email address than yours here, or belongs to somebody else here.',
  groups_missing: 'The sign-in service left out your groups, because there are too many of them.', expired: 'That took too long or began in another browser. Try again.', no_answer: 'The sign-in service does not answer.',
}
export const failureOf = (code: string) => failures[code] ?? 'It did not work. Try again.'
