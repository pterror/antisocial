//! How long everything an account is given lasts, and where each value comes from.
//!
//! Sources: NIST SP 800-63B-4 (Digital Identity Guidelines: Authentication and Authenticator Management, final, August
//! 2025), and the OWASP Session Management and Forgot Password cheat sheets. The risk level taken is NIST's AAL1
//! (*provisional*).

use std::time::Duration;

const MINUTE: u64 = 60;
const DAY: u64 = 24 * 60 * MINUTE;

/// NIST 800-63B-4 §2.1.3: at AAL1 the reauthentication overall timeout SHOULD be no more than 30 days. An inactivity
/// timeout MAY be applied but isn't required, so there is none. OWASP Session Management ("Idle Timeout") gives 15-30
/// minutes for low-risk applications instead; which to follow is the user's.
pub const SESSION_DAYS: i32 = 30;
/// How recent a sign-in must be to add or remove a way in. NIST 800-63B-4 §4.1.2.1 requires authenticating before
/// binding another authenticator and OWASP Session Management asks for reauthentication after high-risk events,
/// neither with a time; 10 minutes is the validity NIST gives a binding code (§4.1.2.2).
pub const FRESH: Duration = Duration::from_secs(10 * MINUTE);
/// NIST 800-63B-4 §3.1.3.2: an out-of-band authentication is invalid unless completed within 10 minutes, and its
/// secret is accepted once. NIST doesn't allow email as out-of-band (§3.1.3.1); the limit is used as the nearest one.
/// OWASP Forgot Password gives no time ("single use and expire after an appropriate period").
pub const EMAIL_LINK: Duration = Duration::from_secs(10 * MINUTE);
/// A device-key or passkey challenge: for one ceremony, taken once.
pub const CHALLENGE: Duration = Duration::from_secs(5 * MINUTE);
/// A sign-in with another provider, from leaving to coming back.
pub const PROVIDER_FLOW: Duration = Duration::from_secs(10 * MINUTE);
/// RFC 6749 §4.1.2: a maximum authorization code lifetime of 10 minutes is RECOMMENDED.
pub const APP_CODE: Duration = Duration::from_secs(MINUTE);
/// An access token given to an app; ended earlier by signing out everywhere.
pub const APP_TOKEN: Duration = Duration::from_secs(10 * MINUTE);
/// How long what apps are told is signed with one key before the next takes over, *provisional*: no source here sets
/// it. The next key is published a whole period before it signs, so apps that keep the key set see it first; one
/// that's ended stays published until the tokens it signed have expired.
pub const SIGNING_KEY: Duration = Duration::from_secs(30 * DAY);
/// An invite when whoever makes it doesn't say, *provisional*: 7 days, a common default for invite links.
pub const INVITE: Duration = Duration::from_secs(7 * DAY);
/// A token a program holds, when whoever makes it doesn't say, and the most one may last, *provisional*: no source
/// here sets either. Signing out everywhere, revoking it or removing its account ends it at once.
pub const TOKEN: Duration = Duration::from_secs(90 * DAY);
pub const TOKEN_MOST: Duration = Duration::from_secs(365 * DAY);
