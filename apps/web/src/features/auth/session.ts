import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@bjj/shared';
import { api, ApiRequestError } from '../../lib/api';

export const ME_KEY = ['me'] as const;

/** The logged-in user, or null when there is no valid session. */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return await api<MeResponse>('/auth/me');
      } catch (e) {
        if (e instanceof ApiRequestError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useSetMe() {
  const qc = useQueryClient();
  return (me: MeResponse | null) => {
    // Everything cached belongs to the previous user/gym: drop it before showing the new one.
    // Not qc.clear(): that also removes the ['me'] query RequireSession is observing, and the new
    // data then lands in a fresh query nobody watches — login succeeded server-side but the
    // screen stayed on the form (found testing the built app in Chrome).
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] });
    qc.setQueryData(ME_KEY, me);
  };
}

/** The session inside the authenticated part of the app, where RequireSession guarantees one. */
export function useSession(): MeResponse {
  const { data } = useMe();
  if (!data) throw new Error('useSession() used outside RequireSession');
  return data;
}
