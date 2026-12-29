import { Box, Heading, VStack } from '@chakra-ui/react';
import { useId, type ReactNode } from 'react';

export interface SettingsSectionProps {
  title: string;
  children: ReactNode;
}

export const SettingsSection = ({ title, children }: SettingsSectionProps) => {
  const headingId = useId();

  return (
    <Box
      as="section"
      aria-labelledby={headingId}
      borderWidth="1px"
      borderRadius="md"
      p={4}
      w="full"
    >
      <VStack align="start" gap={3}>
        <Heading as="h2" size="md" id={headingId}>
          {title}
        </Heading>
        {children}
      </VStack>
    </Box>
  );
};
