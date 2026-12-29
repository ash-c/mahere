import { Box, Heading, VStack } from '@chakra-ui/react';
import { createFileRoute } from '@tanstack/react-router';
import { PrivacySection } from '../../../components/settings/PrivacySection.js';
import { ProfileSection } from '../../../components/settings/ProfileSection.js';
import { StatusTemplateSection } from '../../../components/settings/StatusTemplateSection.js';

const SettingsPage = () => (
  <Box maxW="3xl" mx="auto" py={10} px={6}>
    <VStack align="start" gap={6}>
      <Heading as="h1" size="2xl">
        Settings
      </Heading>
      <ProfileSection />
      <PrivacySection />
      <StatusTemplateSection />
    </VStack>
  </Box>
);

export const Route = createFileRoute('/_authed/app/settings')({
  component: SettingsPage,
});
