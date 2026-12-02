import { getActiveLocale, getMessages, type Locale } from '@/i18n';

export class ApiError extends Error {
  public readonly code: number;
  public readonly httpStatus: number;
  public readonly rawMessage?: string;
  public readonly retryAfterSeconds?: number;

  constructor(params: {
    code: number;
    httpStatus: number;
    rawMessage?: string;
    retryAfterSeconds?: number;
  }) {
    const friendly = getFriendlyErrorMessage(params.code, params.httpStatus);
    super(friendly);
    this.name = 'ApiError';
    this.code = params.code;
    this.httpStatus = params.httpStatus;
    this.rawMessage = params.rawMessage;
    this.retryAfterSeconds = params.retryAfterSeconds;
  }
}

export function getFriendlyErrorMessage(
  code?: number,
  httpStatus?: number,
  locale: Locale = getActiveLocale()
): string {
  const errors = getMessages(locale).errors;
  if (code !== undefined && code in errors) {
    return errors[code];
  }
  if (httpStatus === 429) return errors[4029];
  if (httpStatus === 401) return errors[1006];
  if (httpStatus === 403) return errors[1007];
  return errors[9999];
}
