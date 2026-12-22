import { Link as ChakraLink, Text } from '@chakra-ui/react';
import { createFileRoute, Link as RouterLink, useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { authClient, sendOtp } from '../auth/client.js';
import { formatAuthError, getSafeRedirect } from '../auth/errors.js';
import { OtpAuthForm } from '../auth/OtpAuthForm.js';

const SignInPage = () => {
  const navigate = useNavigate();
  const { redirect: redirectParam } = Route.useSearch();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSendCode = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await sendOtp(email, 'sign-in');
      if (result.error) {
        setErrorMessage(formatAuthError(result.error));
        return;
      }
      setStep('code');
    } catch {
      setErrorMessage('Unable to send a sign-in code right now. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyCode = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await authClient.signIn.emailOtp({
        email: email.trim(),
        otp: otp.trim(),
      });
      if (result.error) {
        setErrorMessage(formatAuthError(result.error));
        return;
      }
      await navigate({ to: getSafeRedirect(redirectParam) });
    } catch {
      setErrorMessage('Unable to verify the sign-in code right now. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <OtpAuthForm
      title="Sign in to Mahere"
      description={
        step === 'email'
          ? 'Enter your email address to receive a one-time sign-in code.'
          : `If an account exists for ${email.trim()}, we've sent a 6-digit code.`
      }
      step={step}
      errorMessage={errorMessage}
      email={email}
      onEmailChange={setEmail}
      otp={otp}
      onOtpChange={setOtp}
      isSubmitting={isSubmitting}
      sendLabel="Send sign-in code"
      verifyLabel="Verify and sign in"
      changeLabel="Change email"
      onSendCode={handleSendCode}
      onVerifyCode={handleVerifyCode}
      onChangeStep={() => {
        setStep('email');
        setOtp('');
        setErrorMessage(null);
      }}
      footer={
        <Text fontSize="sm" color="fg.muted">
          New to Mahere?{' '}
          <ChakraLink asChild colorPalette="teal" fontWeight="medium">
            <RouterLink to="/sign-up" search={redirectParam ? { redirect: redirectParam } : {}}>
              Create an account
            </RouterLink>
          </ChakraLink>
        </Text>
      }
    />
  );
};

export const Route = createFileRoute('/sign-in')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
  }),
  component: SignInPage,
});
