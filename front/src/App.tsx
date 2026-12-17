import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Workspace } from "./app/Workspace";

const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

export default function App() {
  return (
    <QueryClientProvider client={client}>
      <Workspace />
    </QueryClientProvider>
  );
}
