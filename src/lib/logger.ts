import * as Sentry from '@sentry/react';

export const logger = {
  error: (message: unknown, ...args: unknown[]) => {
    console.error(message, ...args);
    if (message instanceof Error) {
      Sentry.captureException(message);
    } else {
      Sentry.captureMessage(String(message), 'error');
    }
  },
  warn: (message: unknown, ...args: unknown[]) => {
    console.warn(message, ...args);
    Sentry.captureMessage(String(message), 'warning');
  },
  info: (message: unknown, ...args: unknown[]) => {
    console.log(message, ...args);
  }
};
