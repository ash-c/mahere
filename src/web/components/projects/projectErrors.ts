import { isApiError } from '../../api/client.js';
import { getApiErrorMessages } from '../../api/errors.js';

export const FREE_PROJECT_LIMIT = 3;

export const FREE_PROJECT_LIMIT_MESSAGE =
  'Free plan is limited to 3 projects (archived projects count toward this limit). Delete a project or upgrade to Pro to create more.';

export interface CreateProjectErrors {
  keyError: string | null;
  formErrors: string[];
}

export const formatCreateProjectError = (err: unknown): CreateProjectErrors => {
  if (isApiError(err, 'conflict')) {
    return { keyError: err.message, formErrors: [] };
  }
  if (isApiError(err, 'plan_required') && err.entitlement === 'maxProjects') {
    return { keyError: null, formErrors: [FREE_PROJECT_LIMIT_MESSAGE] };
  }
  return { keyError: null, formErrors: getApiErrorMessages(err) };
};

export const splitCreateValidationIssues = (
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): CreateProjectErrors => {
  let keyError: string | null = null;
  const formErrors: string[] = [];

  for (const issue of issues) {
    if (issue.path[0] === 'key' && keyError === null) {
      keyError = issue.message;
    } else {
      formErrors.push(issue.message);
    }
  }

  return { keyError, formErrors };
};
