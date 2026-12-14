"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { FdaConfig } from "@/lib/fda";

/** Name of the WhatsApp sender configured on this server: "Ikris chatbot" or "Cunnekt". */
export function useWaProvider(): string {
  const { data } = useQuery({ queryKey: ["fda-config"], queryFn: () => api.get<FdaConfig>("/fda/config"), staleTime: 300_000 });
  return data?.whatsapp_provider ?? "Cunnekt";
}
