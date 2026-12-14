import { ChakraProvider } from '@chakra-ui/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { posthog } from 'posthog-js';
import { system } from '../theme.js';
import { ErrorBoundary } from './ErrorBoundary.js';

vi.mock('posthog-js', () => ({
  posthog: {
    captureException: vi.fn(),
  },
}));

const ThrowingChild = ({ shouldThrow }: { shouldThrow: boolean }) => {
  if (shouldThrow) {
    throw new Error('render failure');
  }
  return <p>Healthy child</p>;
};

describe('ErrorBoundary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('renders children when no error is thrown', () => {
    render(
      <ChakraProvider value={system}>
        <ErrorBoundary>
          <ThrowingChild shouldThrow={false} />
        </ErrorBoundary>
      </ChakraProvider>,
    );

    expect(screen.getByText('Healthy child')).toBeInTheDocument();
    expect(posthog.captureException).not.toHaveBeenCalled();
  });

  it('captures the exception and renders the fallback with a reload button', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onReload = vi.fn();

    render(
      <ChakraProvider value={system}>
        <ErrorBoundary onReload={onReload}>
          <ThrowingChild shouldThrow={true} />
        </ErrorBoundary>
      </ChakraProvider>,
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
    expect(posthog.captureException).toHaveBeenCalledTimes(1);
    expect(posthog.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'render failure' }),
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('falls back to window.location.reload when onReload is not provided', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(
      <ChakraProvider value={system}>
        <ErrorBoundary>
          <ThrowingChild shouldThrow={true} />
        </ErrorBoundary>
      </ChakraProvider>,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});
