import { useQueryClient } from "@tanstack/react-query";
import { Unavailable } from "../api/errors";

interface RequestState {
  error: Error | null;
  isPaused: boolean;
}

export function useConnection(
  queries: (RequestState & { isFetching: boolean })[],
  mutations: (RequestState & { reset: () => void })[],
) {
  const client = useQueryClient();
  const unavailable = [...queries, ...mutations].some(
    (result) => result.error instanceof Unavailable || result.isPaused,
  );
  const retrying = queries.some((query) => query.isFetching);

  function reconnect() {
    for (const mutation of mutations) {
      if (mutation.error instanceof Unavailable) mutation.reset();
    }
    void client.refetchQueries({ type: "active" });
  }

  return { unavailable, retrying, reconnect };
}
