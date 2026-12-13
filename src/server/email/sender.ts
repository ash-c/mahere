export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailSender {
  send(msg: EmailMessage): Promise<void>;
}

export const createConsoleSender = (
  log: (message: string) => void = console.info,
): EmailSender => ({
  async send({ to, subject, text }) {
    log(`[mahere:email] to=${to} subject=${subject}\n${text}`);
  },
});
