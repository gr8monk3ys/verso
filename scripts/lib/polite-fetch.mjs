/**
 * Requests to a museum's or a volunteer project's API: spaced out, retried when
 * the server says "not now", and naming who is asking.
 */
export const USER_AGENT = "Verso/0.1 (catalogue build; https://github.com/gr8monk3ys/verso)";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {number} perSecond requests started per second, at most
 * @returns {(url: string, init?: RequestInit) => Promise<any | null>} the JSON, or null for a 404
 */
export function politeJson(perSecond, { attempts = 6, fetcher = fetch, backoff = 2000 } = {}) {
  let next = 0;
  return async (url, init = {}) => {
    for (let attempt = 1; ; attempt++) {
      const start = Math.max(Date.now(), next);
      next = start + 1000 / perSecond;
      await wait(start - Date.now());
      let problem;
      try {
        const response = await fetcher(url, {
          ...init,
          headers: { "user-agent": USER_AGENT, accept: "application/json", ...init.headers },
          signal: AbortSignal.timeout(90_000),
        });
        if (response.ok) return await response.json();
        if (response.status === 404) return null;
        problem = `answered ${response.status}`;
        // The Met's front door answers 403 to a burst; anything else 4xx is ours to fix.
        if (response.status < 500 && ![403, 408, 429].includes(response.status)) attempt = attempts;
      } catch (error) {
        problem = String(error?.message ?? error);
      }
      if (attempt >= attempts) throw new Error(`${new URL(url).host} ${problem}`);
      // Everyone waits, not only this request: the server asked the program to slow down.
      next = Math.max(next, Date.now() + backoff * 2 ** (attempt - 1));
    }
  };
}
