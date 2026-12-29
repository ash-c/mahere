import { useRef, useState } from 'react';
import { getApiErrorMessages } from '../../api/errors.js';

export const useStatusAction = () => {
  const inFlight = useRef(false);
  const [isBusy, setIsBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    if (inFlight.current) {
      return false;
    }
    inFlight.current = true;
    setIsBusy(true);
    setErrors([]);
    try {
      await action();
      return true;
    } catch (err) {
      setErrors(getApiErrorMessages(err));
      return false;
    } finally {
      inFlight.current = false;
      setIsBusy(false);
    }
  };

  return { isBusy, errors, setErrors, run };
};
