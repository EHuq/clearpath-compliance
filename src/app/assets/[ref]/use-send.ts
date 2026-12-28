"use client";
import { useState, useTransition } from "react";
import type { Result } from "@/lib/core/types";

type Failure = Extract<Result, { ok: false }>;

/** Runs a server action. Keeps the page and its text in place if the request fails. */
export function useSend() {
  const [pending, start] = useTransition();
  const [failure, setFailure] = useState<Failure | null>(null);
  function send<T>(work: () => Promise<Result<T>>, done?: (data: T) => void) {
    start(async () => {
      let result: Result<T>;
      try {
        result = await work();
      } catch {
        result = { ok: false, error: "That didn't save. Your text is still here, so please try again." };
      }
      setFailure(result.ok ? null : result);
      if (result.ok) done?.(result.data);
    });
  }
  return { pending, failure, send };
}
