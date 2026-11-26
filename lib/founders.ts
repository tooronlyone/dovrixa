export const FOUNDER_EMAILS = ["hassan@d-hag.com", "mansoor@d-hag.com"] as const;

export function isFounderEmail(email: string) {
  return FOUNDER_EMAILS.includes(email.toLowerCase() as typeof FOUNDER_EMAILS[number]);
}

export function isFounderUser(user: { email: string; isAdmin: boolean }) {
  return user.isAdmin && isFounderEmail(user.email);
}
