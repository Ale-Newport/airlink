import { useEffect, useReducer } from 'react';
import { useClient } from '../client/ClientProvider.js';
import { safetyCenterFor, type SafetyCenter } from './safetyCenter.js';

/** The safety centre, re-rendering the caller whenever its state changes. */
export function useSafety(): SafetyCenter {
  const center = safetyCenterFor(useClient());
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => center.subscribe(bump), [center]);
  return center;
}
