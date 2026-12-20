import { buildHostedPairingUrl } from "../../hostedPairing";
import { setPairingTokenOnUrl } from "@t3tools/shared/remote";

export function resolveDesktopPairingUrl(endpointUrl: string, credential: string): string {
  const url = new URL(endpointUrl);
  url.pathname = "/pair";
  return setPairingTokenOnUrl(url, credential).toString();
}

export function resolveHostedPairingUrl(endpointUrl: string, credential: string): string | null {
  const url = new URL(endpointUrl);
  if (url.protocol !== "https:") {
    return null;
  }

  // Kov fork: no hosted app of its own unless one is configured, so an HTTPS backend serves the
  // pairing page itself instead of sending the device to the upstream website.
  if (!import.meta.env.VITE_HOSTED_APP_URL?.trim()) {
    return resolveDesktopPairingUrl(endpointUrl, credential);
  }

  return buildHostedPairingUrl({
    host: endpointUrl,
    token: credential,
  });
}
