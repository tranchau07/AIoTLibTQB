const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

export function sanitizeRedirectTarget(rawNext: string | null): string {
  if (!rawNext || typeof rawNext !== 'string') {
    return '/dashboard';
  }
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    CONTROL_CHAR_PATTERN.test(trimmed)
  ) {
    return '/dashboard';
  }
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (
      parsed.origin !== 'http://localhost' ||
      !parsed.pathname.startsWith('/') ||
      parsed.pathname.startsWith('//')
    ) {
      return '/dashboard';
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '/dashboard';
  }
}
