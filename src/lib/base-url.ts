/** Where this deployment is reached from outside, for links that leave the app: mail, the sitemap. */
export const baseUrl = () =>
  (process.env.VERSO_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
