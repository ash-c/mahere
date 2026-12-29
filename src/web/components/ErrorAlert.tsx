import { Box, Text } from '@chakra-ui/react';

export interface ErrorAlertProps {
  messages: string[];
}

export const ErrorAlert = ({ messages }: ErrorAlertProps) => (
  <Box
    role="alert"
    borderWidth="1px"
    borderColor="red.500"
    borderRadius="md"
    p={3}
    color="red.600"
    w="full"
  >
    {messages.map((message) => (
      <Text key={message}>{message}</Text>
    ))}
  </Box>
);
