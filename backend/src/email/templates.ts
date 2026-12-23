import { z } from "zod";

// The emails the site sends: plain words, one button, no tracking. Every value put into the HTML is escaped.

const link = z.object({ url: z.url({ protocol: /^https?$/ }).max(2000) });

/** Each email and the data it shows. */
export const EMAILS = { "auth.verify": link, "auth.reset": link };

export type EmailName = keyof typeof EMAILS;
export type EmailData<N extends EmailName> = z.infer<(typeof EMAILS)[N]>;

interface Content {
  subject: string;
  heading: string;
  text: string;
  button: { label: string; url: string };
  after: string;
}

const content: { [N in EmailName]: (data: EmailData<N>) => Content } = {
  "auth.verify": ({ url }) => ({
    subject: "Confirm your email for CeyLiving",
    heading: "Confirm your email",
    text: "One click to finish setting up your CeyLiving account.",
    button: { label: "Confirm email", url },
    after: "The link works once and expires in 1 hour. If you didn’t create a CeyLiving account, ignore this email.",
  }),
  "auth.reset": ({ url }) => ({
    subject: "Set a new CeyLiving password",
    heading: "Set a new password",
    text: "Someone (hopefully you) asked to reset your CeyLiving password.",
    button: { label: "Choose a new password", url },
    after:
      "The link works once and expires in 1 hour. Setting a new password signs you out everywhere else. If you didn’t ask for this, ignore this email: your password stays the same.",
  }),
};

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function renderEmail(name: EmailName, data: unknown): { subject: string; html: string; text: string } {
  const c = content[name](EMAILS[name].parse(data));
  const e = escapeHtml;
  const sans = "font-family:Arial,sans-serif;line-height:1.5";
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${e(c.subject)}</title>
  </head>
  <body style="margin:0;padding:24px 12px;background:#eef0e8;color:#13241c">
    <div style="max-width:456px;margin:0 auto;padding:32px;background:#f8f9f4;border-radius:8px">
      <p style="font-family:Georgia,serif;font-size:18px;margin:0 0 20px;color:#1f4d3a">CeyLiving</p>
      <h1 style="font-family:Georgia,serif;font-size:24px;font-weight:normal;margin:0 0 16px">${e(c.heading)}</h1>
      <p style="${sans};font-size:15px;margin:0 0 14px">${e(c.text)}</p>
      <p style="margin:28px 0">
        <a href="${e(c.button.url)}" style="${sans};background:#1f4d3a;color:#f8f9f4;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:bold;display:inline-block">${e(c.button.label)}</a>
      </p>
      <p style="${sans};font-size:13px;color:#46534b;margin:0">${e(c.after)}</p>
    </div>
  </body>
</html>`;
  const text = `${c.text}\n\n${c.button.label}: ${c.button.url}\n\n${c.after}\n\nCeyLiving`;
  return { subject: c.subject, html, text };
}
