import * as Sentry from '@sentry/react';

export const logger = {
  error: (message: unknown, ...args: unknown[]) => {
    console.error(message, ...args);
    
    const errorObj = message instanceof Error ? message : args.find(a => a instanceof Error) as Error | undefined;
    
    if (errorObj) {
      Sentry.captureException(errorObj, {
        extra: { 
          logMessage: typeof message === 'string' ? message : String(message), 
          args 
        }
      });
    } else {
      Sentry.captureMessage(String(message), {
        level: 'error',
        extra: { args }
      });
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
