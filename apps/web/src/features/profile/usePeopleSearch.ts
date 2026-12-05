import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api.ts';

export type Person = {
  auth_user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
};

export function usePeopleSearch(value: string) {
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(value.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [value]);
  const valid = /^[A-Za-z0-9_-]{2,30}$/.test(search);
  return useQuery({
    queryKey: ['people-search', search],
    enabled: valid && search === value.trim(),
    staleTime: 30_000,
    queryFn: ({ signal }) =>
      apiRequest<Person[]>(`/users/search?q=${encodeURIComponent(search)}`, { signal }),
  });
}
