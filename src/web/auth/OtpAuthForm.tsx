import { Box, Button, Field, Heading, HStack, Input, Text, VStack } from '@chakra-ui/react';
import type { FormEvent, ReactNode } from 'react';

export interface OtpAuthFormProps {
  title: string;
  description: string;
  step: 'email' | 'code';
  errorMessage: string | null;
  email: string;
  onEmailChange: (value: string) => void;
  otp: string;
  onOtpChange: (value: string) => void;
  isSubmitting: boolean;
  sendLabel: string;
  verifyLabel: string;
  changeLabel: string;
  onSendCode: (event: FormEvent) => void;
  onVerifyCode: (event: FormEvent) => void;
  onChangeStep: () => void;
  extraEmailFields?: ReactNode;
  footer?: ReactNode;
}

export const OtpAuthForm = ({
  title,
  description,
  step,
  errorMessage,
  email,
  onEmailChange,
  otp,
  onOtpChange,
  isSubmitting,
  sendLabel,
  verifyLabel,
  changeLabel,
  onSendCode,
  onVerifyCode,
  onChangeStep,
  extraEmailFields,
  footer,
}: OtpAuthFormProps) => (
  <Box maxW="md" mx="auto" py={16} px={6}>
    <VStack align="stretch" gap={6}>
      <VStack align="start" gap={2}>
        <Heading as="h1" size="2xl">
          {title}
        </Heading>
        <Text color="fg.muted">{description}</Text>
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
        <form onSubmit={onSendCode}>
          <VStack align="stretch" gap={4}>
            {extraEmailFields}
            <Field.Root required>
              <Field.Label>Email address</Field.Label>
              <Input
                type="email"
                value={email}
                onChange={(event) => onEmailChange(event.target.value)}
                autoComplete="email"
                placeholder="you@example.com"
              />
            </Field.Root>
            <Button type="submit" colorPalette="teal" loading={isSubmitting}>
              {sendLabel}
            </Button>
          </VStack>
        </form>
      ) : (
        <form onSubmit={onVerifyCode}>
          <VStack align="stretch" gap={4}>
            <Field.Root required>
              <Field.Label>One-time code</Field.Label>
              <Input
                type="text"
                value={otp}
                onChange={(event) => onOtpChange(event.target.value)}
                autoComplete="one-time-code"
                inputMode="numeric"
                placeholder="123456"
              />
            </Field.Root>
            <HStack gap={3}>
              <Button type="submit" colorPalette="teal" loading={isSubmitting} flex={1}>
                {verifyLabel}
              </Button>
              <Button type="button" variant="outline" onClick={onChangeStep}>
                {changeLabel}
              </Button>
            </HStack>
          </VStack>
        </form>
      )}

      {footer}
    </VStack>
  </Box>
);
