import { describe, expect, it, vi } from 'vitest';
import { createConsoleSender } from './sender.js';

describe('createConsoleSender', () => {
  it('logs the recipient, subject, and message text with the mahere:email prefix', async () => {
    const log = vi.fn();
    const sender = createConsoleSender(log);

    await sender.send({
      to: 'dev@example.com',
      subject: 'Your Mahere sign-in code',
      text: 'Your code is 123456.',
    });

    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      '[mahere:email] to=dev@example.com subject=Your Mahere sign-in code\nYour code is 123456.',
    );
  });

  it('defaults to console.info when no logger is passed', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const sender = createConsoleSender();

    await sender.send({
      to: 'default@example.com',
      subject: 'Test',
      text: 'Body',
    });

    expect(infoSpy).toHaveBeenCalledWith(
      '[mahere:email] to=default@example.com subject=Test\nBody',
    );
  });
});
