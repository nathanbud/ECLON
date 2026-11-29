import { useQuery } from '@tanstack/react-query'
import { getLookups, type Lookups } from '../api'

/**
 * Offices (the old `restrik` table) only matter once a cooperative has more than one. With exactly one, every member and user is in it (a new member is given office 1),
 * so the office choices are hidden: the Office field of the member profile and of a user's settings, and the Offices card of Settings (the screen stays reachable from
 * Departments and the search, to add a second one). They come back by themselves once a second office is added. With none, nothing is hidden, so the missing office is seen.
 */
export const singleOffice = (lk: Lookups | undefined) => !!lk?.restrik && Object.keys(lk.restrik).length === 1

/** The same, read from the lookups the screens already share. False until they have loaded, so nothing is hidden on a guess. */
export function useSingleOffice(): boolean {
  const { data } = useQuery({ queryKey: ['lookups'], queryFn: getLookups, staleTime: 300_000 })
  return singleOffice(data)
}

/** A user's Offices setting (`access.AccessRestrik`) when there is only one office to choose. */
export const isOnlyOfficeChoice = (f: { key: string; options?: unknown[] }) => f.key === 'AccessRestrik' && (f.options?.length ?? 0) === 1
