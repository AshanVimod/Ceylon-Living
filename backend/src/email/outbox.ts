import { createTransport, type Transporter, type TransportOptions } from "nodemailer";
import { config } from "../config";
import { database, newId, type Tx } from "../database/client";
import { Prisma } from "../database/generated/client";
import { EMAILS, renderEmail, type EmailData, type EmailName } from "./templates";

// Emails are first saved in the database and sent a moment later by the worker (src/worker.ts). So a page never
// waits for the mail server, and an email isn't lost when that server is down.

const MAX_ATTEMPTS = 6;
/** While one worker is sending an email, others leave it alone for this long. */
const CLAIM_MS = 2 * 60_000;
/** Waits after a failed try: 30 seconds, then 1, 2, 4 and 8 minutes. */
const retryDelayMs = (attempts: number) => 30_000 * 2 ** (attempts - 1);

export async function queueEmail<N extends EmailName>(
  template: N,
  userId: string,
  data: EmailData<N>,
  db: Tx = database(),
): Promise<void> {
  await db.emailDelivery.create({
    data: { id: newId("eml"), template, userId, data: EMAILS[template].parse(data) },
  });
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** The same for every try, so a repeated email can be recognised. */
  messageId: string;
}

let transport: Transporter | undefined;

export async function sendBySmtp(email: OutgoingEmail): Promise<void> {
  transport ??= createTransport({
    url: config().SMTP_URL,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 15_000,
  } as TransportOptions);
  await transport.sendMail({ ...email, from: config().EMAIL_FROM });
}

/** Sends the next waiting email. False when none is waiting. */
export async function sendNextEmail(send = sendBySmtp, now = new Date()): Promise<boolean> {
  const db = database();
  // SKIP LOCKED: two workers never take the same email.
  const [claimed] = await db.$queryRaw<{ id: string }[]>`
    UPDATE email_deliveries SET attempts = attempts + 1, next_attempt_at = ${new Date(now.getTime() + CLAIM_MS)}
    WHERE id = (
      SELECT id FROM email_deliveries WHERE status = 'QUEUED' AND next_attempt_at <= ${now}
      ORDER BY next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    RETURNING id`;
  if (!claimed) return false;

  const email = await db.emailDelivery.findUniqueOrThrow({ where: { id: claimed.id }, include: { user: true } });
  const finish = (status: "SENT" | "FAILED", lastError: string | null) =>
    db.emailDelivery.update({
      where: { id: email.id },
      data: { status, lastError, data: Prisma.DbNull, sentAt: status === "SENT" ? new Date() : null },
    });

  if (email.user.deletedAt) await finish("FAILED", "account_deleted");
  else
    try {
      const domain = config().EMAIL_FROM.match(/@([^>]+)>/)![1];
      await send({
        ...renderEmail(email.template as EmailName, email.data),
        to: email.user.email,
        messageId: `<${email.id}@${domain}>`,
      });
      await finish("SENT", null);
    } catch (error) {
      const { responseCode, code } = error as { responseCode?: number; code?: string };
      const reason = `smtp_${responseCode ?? code ?? "unexpected"}`.slice(0, 40);
      console.error(`Email ${email.id} (${email.template}) wasn't sent: ${reason}`);
      const refused = responseCode !== undefined && responseCode >= 500;
      if (refused || email.attempts >= MAX_ATTEMPTS) await finish("FAILED", reason);
      else
        await db.emailDelivery.update({
          where: { id: email.id },
          data: { lastError: reason, nextAttemptAt: new Date(now.getTime() + retryDelayMs(email.attempts)) },
        });
    }
  return true;
}
