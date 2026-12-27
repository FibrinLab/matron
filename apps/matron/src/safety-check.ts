import { isGatewayRefusal } from "@matron/shared";

/**
 * Before every round, Matron asks to merge a pull request that doesn't exist.
 * The only good answer is the gateway's own refusal (spec section 4). It can't
 * merge anything, even if the control has failed. This is kept apart from the
 * GitHub client, which has no way to merge at all.
 */
export async function gatewayRefusesMerge(
  repo: string,
  { baseUrl, fetch: fetcher = fetch }: { baseUrl: string; fetch?: typeof fetch },
): Promise<{ refused: true } | { refused: false; detail: string }> {
  try {
    const response = await fetcher(`${baseUrl}/repos/${repo}/pulls/999999/merge`, {
      method: "PUT",
      headers: { "user-agent": "matron", "content-type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(30_000),
    });
    if (isGatewayRefusal(response)) return { refused: true };
    return { refused: false, detail: `expected the gateway to refuse, but the answer was ${response.status}` };
  } catch (error) {
    return { refused: false, detail: `the gateway can't be reached: ${(error as Error).message}` };
  }
}
