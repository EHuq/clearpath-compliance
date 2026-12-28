"use client";
import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";

/** A form button that disables itself while its form is sending. */
export function SubmitButton({ busy = "Saving…", className = "button button-primary", children, disabled, ...props }: ComponentProps<"button"> & { busy?: string }) {
  const { pending } = useFormStatus();
  return <button {...props} type="submit" className={className} disabled={disabled || pending}>{pending ? busy : children}</button>;
}
