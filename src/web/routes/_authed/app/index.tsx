import { createFileRoute } from '@tanstack/react-router';
import { ProjectsDashboard } from '../../../components/projects/ProjectsDashboard.js';

export const Route = createFileRoute('/_authed/app/')({
  component: ProjectsDashboard,
});
