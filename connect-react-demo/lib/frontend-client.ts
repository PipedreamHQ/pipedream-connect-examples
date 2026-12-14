import {
  type PipedreamEnvironment,
  type ProjectEnvironment,
} from "@pipedream/sdk/browser";
import { QueryClient } from "@tanstack/react-query";
import { createConnectClient } from "@/lib/connect-client";

export const queryClient = new QueryClient();

export const CONNECT_BASE_URL = `https://${process.env.NEXT_PUBLIC_PIPEDREAM_FRONTEND_HOST || "pipedream.com"}`;

export function createClient(externalUserId: string) {
  const frontendHost = process.env.NEXT_PUBLIC_PIPEDREAM_FRONTEND_HOST;
  const environment = process.env.NEXT_PUBLIC_PIPEDREAM_ENVIRONMENT as PipedreamEnvironment || undefined;
  const projectEnvironment = process.env.NEXT_PUBLIC_PIPEDREAM_PROJECT_ENVIRONMENT as ProjectEnvironment;

  return createConnectClient({
    ...(frontendHost && { frontendHost }),
    ...(environment && { environment }),
    ...(projectEnvironment && { projectEnvironment }),
    externalUserId,
  });
}
