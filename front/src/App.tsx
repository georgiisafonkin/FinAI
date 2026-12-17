import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LanguageProvider } from "./shared/language";
import { Workspace } from "./app/Workspace";

const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

export default function App() {
  return (
    <QueryClientProvider client={client}>
      <LanguageProvider>
        <Workspace />
      </LanguageProvider>
    </QueryClientProvider>
  );
}
