import { Switch, Text } from '@chakra-ui/react';
import { useState } from 'react';
import { hasOptedOutOfCapture, setCaptureOptOut } from '../../observability/posthog.js';
import { SettingsSection } from './SettingsSection.js';

export const PrivacySection = () => {
  const [optedOut, setOptedOut] = useState(() => hasOptedOutOfCapture());

  return (
    <SettingsSection title="Privacy">
      <Switch.Root
        checked={!optedOut}
        onCheckedChange={(details) => {
          const nextOptedOut = !details.checked;
          setCaptureOptOut(nextOptedOut);
          setOptedOut(nextOptedOut);
        }}
      >
        <Switch.HiddenInput />
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <Switch.Label>Share anonymous error reports and usage analytics</Switch.Label>
      </Switch.Root>
      <Text fontSize="sm" color="fg.muted">
        Applies to this browser only. No task content or email address is ever sent.
      </Text>
    </SettingsSection>
  );
};
