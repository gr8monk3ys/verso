/**
 * Outbound mail.
 *
 * Verso sends a password reset, and to members who asked for it and confirmed
 * the address a watchlist alert and a weekly summary (domain/mail-store.mjs
 * decides who and when). It
 * has no marketing list, so this is deliberately not an email-service
 * integration. It is a seam.
 *
 *   log      (default) writes the message to the server log. On a
 *            single-operator deployment that is genuinely enough: the operator
 *            reads the log and sends the link. It is also what makes the reset
 *            flow testable without a vendor.
 *   webhook  POSTs {to, from, subject, text, headers?} to VERSO_MAIL_WEBHOOK. Point it at
 *            Postmark, Resend, an SMTP bridge, or a Slack channel.
 *   none     drops mail silently. For CI.
 *
 * Nothing in the app branches on which one is configured: the reset flow
 * behaves identically either way, including its response to an unknown address.
 */

import { plainAddress } from "./address.mjs";

/** @typedef {{to: string, subject: string, text: string, unsubscribe?: string}} Mail */

function logTransport(mail) {
  console.info(
    `[mail] to=${mail.to} subject=${JSON.stringify(mail.subject)}\n${mail.text}`,
  );
  return true;
}

async function webhookTransport(mail, endpoint) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(process.env.VERSO_MAIL_TOKEN
        ? { authorization: `Bearer ${process.env.VERSO_MAIL_TOKEN}` }
        : {}),
    },
    body: JSON.stringify({
      to: mail.to,
      from: process.env.VERSO_MAIL_FROM ?? "verso@localhost",
      subject: mail.subject,
      text: mail.text,
      // The header mail clients turn into their own unsubscribe control; `headers` is Resend's field for it.
      // shortcut: a link only, no List-Unsubscribe-Post, so the click opens the page with its button; add a POST route for one-click when volume makes Gmail and Yahoo require it
      ...(mail.unsubscribe ? { headers: { "List-Unsubscribe": `<${mail.unsubscribe}>` } } : {}),
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`mail webhook ${response.status}`);
  return true;
}

/**
 * @param {Mail} mail
 * @returns {Promise<boolean>} whether the message was handed off
 */
export async function sendMail(mail) {
  const transport = process.env.VERSO_MAIL ?? "log";
  // Accounts made before sign-up checked the address can hold anything in that field.
  const to = plainAddress(mail.to);
  if (!to) {
    console.error("[mail] not sent: the recipient is not one plain address");
    return false;
  }
  mail = { ...mail, to };
  try {
    if (transport === "none") return true;
    if (transport === "webhook") {
      const endpoint = process.env.VERSO_MAIL_WEBHOOK;
      if (!endpoint) {
        // Falling back silently means an operator who *thinks* mail is configured
        // finds out at the moment a locked-out user needs a reset link.
        console.error(
          "[mail] VERSO_MAIL=webhook but VERSO_MAIL_WEBHOOK is unset — logging instead",
        );
        return logTransport(mail);
      }
      return await webhookTransport(mail, endpoint);
    }
    return logTransport(mail);
  } catch (error) {
    // A failed send must never surface to the user as "that address exists":
    // the caller's response is identical either way.
    console.error("[mail] send failed", error);
    return false;
  }
}

export function resetEmail(handle, url) {
  return {
    subject: "Reset your Verso password",
    text: [
      `Someone asked to reset the password for @${handle}.`,
      "",
      `Open this link within the hour to choose a new one:`,
      url,
      "",
      "If that wasn't you, ignore this. Nothing has changed, and the link",
      "expires on its own.",
    ].join("\n"),
  };
}

/** Sent to an address when its member asks for mail: nothing else goes there until its button is pressed. */
export function confirmEmail(handle, url) {
  return {
    subject: "Confirm email from Verso",
    text: [
      `Someone signed in to Verso as @${handle} asked for email at this address.`,
      "",
      "To start it, open this page and press the button:",
      url,
      "",
      "If that was not you, do nothing. Nothing else is sent to this address unless it is confirmed.",
    ].join("\n"),
  };
}

const footer = (unsubscribe) => [
  "",
  "--",
  "You asked for this in your Verso settings. To stop all mail from Verso:",
  unsubscribe,
];

/** One Alert, as it happens. */
export function alertEmail({ body, url, unsubscribe }) {
  return { subject: body, text: [body, "", url, ...footer(unsubscribe)].join("\n"), unsubscribe };
}

const DIGEST_LINES = 20;

/** What gathered in Alerts since the last summary: `items` are {body, url}, oldest first. */
export function digestEmail({ items, allUrl, unsubscribe }) {
  const more = items.length - DIGEST_LINES;
  return {
    subject: items.length === 1 ? "One new thing on Verso" : `${items.length} new things on Verso`,
    text: [
      ...items.slice(0, DIGEST_LINES).flatMap((item) => [item.body, `  ${item.url}`, ""]),
      more > 0 ? `and ${more} more: ${allUrl}` : `All of your alerts: ${allUrl}`,
      ...footer(unsubscribe),
    ].join("\n"),
    unsubscribe,
  };
}
