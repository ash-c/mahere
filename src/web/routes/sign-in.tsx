import { Box, Button, Field, Heading, HStack, Input, Text, VStack } from '@chakra-ui/react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { authClient } from '../auth/client.js';

interface AuthClientError {
  code?: string;
  status?: number;
  message?: string;
}

const getSafeRedirect = (redirect?: string): string => {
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
  if (error.code === 'TOO_MANY_ATTEMPTS') {
    return 'Too many invalid attempts. Request a new code to try again.';
  }
  if (error.code === 'INVALID_OTP' || error.code === 'OTP_EXPIRED') {
    return 'That code is invalid or expired. Check the code and try again.';
  }
  return error.message ?? 'Something went wrong. Please try again.';
};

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
      const result = await authClient.emailOtp.sendVerificationOtp({
        email: email.trim(),
        type: 'sign-in',
      });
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
    <Box maxW="md" mx="auto" py={16} px={6}>
      <VStack align="stretch" gap={6}>
        <VStack align="start" gap={2}>
          <Heading as="h1" size="2xl">
            Sign in to Mahere
          </Heading>
          <Text color="fg.muted">
            {step === 'email'
              ? 'Enter your email address to receive a one-time sign-in code.'
              : `Enter the 6-digit code sent to ${email.trim()}.`}
          </Text>
        </VStack>

        {errorMessage && (
          <Box
            role="alert"
            borderWidth="1px"
            borderColor="red.500"
            borderRadius="md"
            p={3}
            color="red.600"
          >
            <Text>{errorMessage}</Text>
          </Box>
        )}

        {step === 'email' ? (
          <form onSubmit={handleSendCode}>
            <VStack align="stretch" gap={4}>
              <Field.Root required>
                <Field.Label>Email address</Field.Label>
                <Input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  placeholder="you@example.com"
                />
              </Field.Root>
              <Button type="submit" colorPalette="teal" loading={isSubmitting}>
                Send sign-in code
              </Button>
            </VStack>
          </form>
        ) : (
          <form onSubmit={handleVerifyCode}>
            <VStack align="stretch" gap={4}>
              <Field.Root required>
                <Field.Label>One-time code</Field.Label>
                <Input
                  type="text"
                  value={otp}
                  onChange={(event) => setOtp(event.target.value)}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  placeholder="123456"
                />
              </Field.Root>
              <HStack gap={3}>
                <Button type="submit" colorPalette="teal" loading={isSubmitting} flex={1}>
                  Verify and sign in
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setStep('email');
                    setOtp('');
                    setErrorMessage(null);
                  }}
                >
                  Change email
                </Button>
              </HStack>
            </VStack>
          </form>
        )}
      </VStack>
    </Box>
  );
};

export const Route = createFileRoute('/sign-in')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
  }),
  component: SignInPage,
});
