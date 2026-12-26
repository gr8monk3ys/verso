/**
 * Where a work's picture comes from, as React Native's `Image` takes it.
 * Wikimedia turns away Android's own name for itself and asks an app to say
 * which one it is. The Art Institute of Chicago does the opposite: it sends its
 * pictures to a phone, and nothing to an app that gives its name.
 */
export const picture = (uri: string): { uri: string; headers?: Record<string, string> } =>
  /^https:\/\/\w+\.wikimedia\.org\//.test(uri)
    ? { uri, headers: { "User-Agent": "Verso/1.0 (https://github.com/gr8monk3ys/verso)" } }
    : { uri };
