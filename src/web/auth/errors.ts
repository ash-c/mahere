export interface AuthClientError {
  code?: string;
  status?: number;
  message?: string;
}

export const getSafeRedirect = (redirect?: string): string => {
  if (redirect && redirect.startsWith('/') && !redirect.startsWith('//')) {
    return redirect;
  }
  return '/app';
};

export const formatAuthError = (error: AuthClientError): string => {
  if (error.status === 429) {
    return 'Too many requests. Please wait a minute and try again.';
  }
  if (error.code === 'signups_closed') {
    return 'Sign-ups are currently closed.';
  }
  if (error.code === 'first_name_required') {
    return 'Please enter your first name to create an account.';
  }
  if (error.code === 'TOO_MANY_ATTEMPTS') {
    return 'Too many invalid attempts. Request a new code to try again.';
  }
  if (error.code === 'INVALID_OTP' || error.code === 'OTP_EXPIRED') {
    return 'That code is invalid or expired. Check the code and try again.';
  }
  return error.message ?? 'Something went wrong. Please try again.';
};
