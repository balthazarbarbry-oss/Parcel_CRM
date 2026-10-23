import nodemailer from "nodemailer";

export function isSmtpConfigured() {
  return Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
  );
}

function getTransporter() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT ?? 587) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

export async function sendMail(options: {
  to: string;
  subject: string;
  text: string;
  /** Version mise en forme (rapports) ; `text` reste la version lisible partout. */
  html?: string;
  /** Pièces jointes (compte rendu en PDF). */
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}) {
  if (!isSmtpConfigured()) {
    throw new Error(
      "SMTP non configuré. Renseigne SMTP_HOST, SMTP_USER et SMTP_PASS dans .env"
    );
  }

  const transporter = getTransporter();
  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: options.to,
    subject: options.subject,
    text: options.text,
    html: options.html,
    attachments: options.attachments,
  });
}
