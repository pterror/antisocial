/**
 * How long everything an account module issues lasts, in ms, and where each value comes from.
 *
 * Sources: NIST SP 800-63B-4 (Digital Identity Guidelines: Authentication and Authenticator
 * Management, final, August 2025), and the OWASP Session Management and Forgot Password cheat
 * sheets. The risk level taken is NIST's AAL1 (*provisional*; DECISIONS-PROVISIONAL Round 12).
 */

export const MINUTE = 60 * 1000;
export const DAY = 24 * 60 * MINUTE;

export const LIFETIME = {
  /** NIST 800-63B-4 §2.1.3: at AAL1 the reauthentication overall timeout SHOULD be no more than 30 days. */
  session: 30 * DAY,
  /**
   * NIST 800-63B-4 §2.1.3: at AAL1 an inactivity timeout MAY be applied but isn't required, so none
   * is shorter than the session. OWASP Session Management ("Idle Timeout") gives 15-30 minutes for
   * low-risk applications instead; which to follow is the user's (Round 12).
   */
  idle: 30 * DAY,
  /**
   * How recent a sign-in must be to add or remove a way in. NIST 800-63B-4 §4.1.2.1 requires
   * authenticating before binding another authenticator and OWASP Session Management asks for
   * reauthentication after high-risk events, neither with a time; 10 minutes is the validity NIST
   * gives a binding code (§4.1.2.2).
   */
  fresh: 10 * MINUTE,
  /**
   * NIST 800-63B-4 §3.1.3.2: an out-of-band authentication is invalid unless completed within 10
   * minutes, and its secret is accepted once. NIST doesn't allow email as out-of-band (§3.1.3.1);
   * the limit is used as the nearest one. OWASP Forgot Password gives no time ("single use and
   * expire after an appropriate period").
   */
  magicLink: 10 * MINUTE,
  /** A device-key or passkey challenge: the node's nonce for one ceremony, taken once. */
  challenge: 5 * MINUTE,
  /** A sign-in with another provider, from leaving to coming back. */
  oidcFlow: 10 * MINUTE,
  /** RFC 6749 §4.1.2: a maximum authorization code lifetime of 10 minutes is RECOMMENDED. */
  providerCode: MINUTE,
  /** An access token the node issues as a provider; ended earlier by sign-out everywhere. */
  providerAccess: 10 * MINUTE,
  /**
   * How long the provider signs with one key before the next takes over, *provisional*: no source
   * here sets it. The next key is published a whole period before it signs, so apps that cache the
   * key set see it first; a retired key stays published until the tokens it signed have expired.
   */
  providerSigningKey: 30 * DAY,
  /**
   * An invite when whoever makes it doesn't say, *provisional*: 7 days, the default expiry of a
   * Discord invite link. Whoever makes one chooses its lifetime.
   */
  invite: 7 * DAY,
  /**
   * A token a program holds, when whoever makes it doesn't say, and the most one may last,
   * *provisional*: no source here sets either. A token has no idle end; signing out everywhere,
   * revoking it or removing its account ends it at once.
   */
  token: 90 * DAY,
  tokenMost: 365 * DAY,
} as const;
