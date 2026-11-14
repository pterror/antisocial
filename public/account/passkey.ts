/** Passkeys: signing in with one, and making one for a new account or to add to this one. */
import { startAuthentication, startRegistration, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { attempt, post, value, type Answer } from "./api.ts";

export function signInWithPasskey(): Promise<Answer> {
  return attempt(async () => {
    const options = await value("passkey/options");
    if (!options.ok) return options;
    const response = await startAuthentication({ optionsJSON: options.value as unknown as PublicKeyCredentialRequestOptionsJSON });
    return post("passkey", { response });
  });
}

/** `signup` makes a new account with it; null adds it to the signed-in one. */
export function makePasskey(signup: { name: string; invite: string | null } | null): Promise<Answer> {
  return attempt(async () => {
    const options = await value("passkey/register-options", { name: signup?.name ?? "account" });
    if (!options.ok) return options;
    const response = await startRegistration({ optionsJSON: options.value as unknown as PublicKeyCredentialCreationOptionsJSON });
    return post("passkey/register", signup === null ? { response, link: true } : { response, signup });
  });
}
