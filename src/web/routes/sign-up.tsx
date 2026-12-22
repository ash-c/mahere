import { Field, Input, Link as ChakraLink, Text } from '@chakra-ui/react';
import { createFileRoute, Link as RouterLink, useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { FIRST_NAME_MAX_LENGTH } from '../../shared/auth.js';
import { authClient, sendOtp } from '../auth/client.js';
import { formatAuthError, getSafeRedirect } from '../auth/errors.js';
import { OtpAuthForm } from '../auth/OtpAuthForm.js';

const SignUpPage = () => {
  const navigate = useNavigate();
  const { redirect: redirectParam } = Route.useSearch();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [firstName, setFirstName] = useState('');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSendCode = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await sendOtp(email, 'sign-up');
      if (result.error) {
        setErrorMessage(formatAuthError(result.error));
        return;
      }
      setStep('code');
    } catch {
      setErrorMessage('Unable to send a sign-up code right now. Please try again.');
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
        name: firstName.trim(),
      });
      if (result.error) {
        setErrorMessage(formatAuthError(result.error));
        return;
      }
      await navigate({ to: getSafeRedirect(redirectParam) });
    } catch {
      setErrorMessage('Unable to verify the sign-up code right now. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <OtpAuthForm
      title="Create your Mahere account"
      description={
        step === 'email'
          ? 'Enter your first name and email address to receive a one-time code.'
          : `Enter the 6-digit code sent to ${email.trim()}.`
      }
      step={step}
      errorMessage={errorMessage}
      email={email}
      onEmailChange={setEmail}
      otp={otp}
      onOtpChange={setOtp}
      isSubmitting={isSubmitting}
      sendLabel="Send sign-up code"
      verifyLabel="Verify and create account"
      changeLabel="Change details"
      onSendCode={handleSendCode}
      onVerifyCode={handleVerifyCode}
      onChangeStep={() => {
        setStep('email');
        setOtp('');
        setErrorMessage(null);
      }}
      extraEmailFields={
        <Field.Root required>
          <Field.Label>First name</Field.Label>
          <Input
            type="text"
            value={firstName}
            onChange={(event) => setFirstName(event.target.value)}
            autoComplete="given-name"
            maxLength={FIRST_NAME_MAX_LENGTH}
            placeholder="Your first name"
          />
        </Field.Root>
      }
      footer={
        <Text fontSize="sm" color="fg.muted">
          Already have an account?{' '}
          <ChakraLink asChild colorPalette="teal" fontWeight="medium">
            <RouterLink to="/sign-in" search={redirectParam ? { redirect: redirectParam } : {}}>
              Sign in
            </RouterLink>
          </ChakraLink>
        </Text>
      }
    />
  );
};

export const Route = createFileRoute('/sign-up')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
  }),
  component: SignUpPage,
});
