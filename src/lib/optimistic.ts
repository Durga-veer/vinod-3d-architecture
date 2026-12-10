import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * Optimistic update: show the change on screen at once, then save it. If the save fails, the
 * screen goes back to what it was and the error is rethrown. Either way the list is
 * refreshed from the server afterwards, so it always ends up matching the database.
 */
export async function optimistic<T>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  change: (current: T) => T,
  save: () => Promise<unknown>,
): Promise<void> {
  // a refetch already in flight would overwrite the optimistic change with old data
  await queryClient.cancelQueries({ queryKey });
  const before = queryClient.getQueryData<T>(queryKey);
  if (before !== undefined) queryClient.setQueryData<T>(queryKey, change(before));
  try {
    await save();
  } catch (e) {
    queryClient.setQueryData<T>(queryKey, before);
    throw e;
  } finally {
    void queryClient.invalidateQueries({ queryKey });
  }
}
