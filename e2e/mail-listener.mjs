// Stands in for the mail provider while the suite runs: the app posts each
// message here (VERSO_MAIL=webhook), and a spec reads back what one address
// was sent with GET /?to=<address>. Started by playwright.config.ts.
import { createServer } from "node:http";

const messages = [];

createServer((request, response) => {
  if (request.method !== "POST") {
    const to = new URL(request.url, "http://localhost").searchParams.get("to");
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(messages.filter((message) => message.to === to)));
    return;
  }
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    messages.push(JSON.parse(body));
    response.end("ok");
  });
}).listen(Number(process.env.MAIL_PORT));
