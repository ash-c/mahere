import { Box, Button, Heading, Text, VStack } from '@chakra-ui/react';
import { Component, type ReactNode } from 'react';
import { captureClientException } from './posthog.js';

export interface ErrorBoundaryProps {
  children: ReactNode;
  onReload?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error): void {
    captureClientException(error);
  }

  private handleReload = (): void => {
    if (this.props.onReload) {
      this.props.onReload();
      return;
    }
    window.location.reload();
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <Box maxW="md" mx="auto" py={16} px={6} role="alert">
          <VStack align="start" gap={4} borderWidth="1px" borderRadius="md" p={6}>
            <Heading as="h1" size="xl">
              Something went wrong
            </Heading>
            <Text color="fg.muted">
              An unexpected error occurred. Reload the page to try again.
            </Text>
            <Button onClick={this.handleReload}>Reload</Button>
          </VStack>
        </Box>
      );
    }

    return this.props.children;
  }
}
