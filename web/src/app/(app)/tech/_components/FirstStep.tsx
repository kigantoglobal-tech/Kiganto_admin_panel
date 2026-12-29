"use client";

import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";

/**
 * The first step of a form in two steps: its answer goes into the address, and
 * the second step takes the place of the first in the browser's history. So
 * Cancel and Back lead to where the form was opened. Without script it is a
 * plain GET form.
 */
export function FirstStep({
  action,
  ...rest
}: Omit<ComponentProps<"form">, "action" | "method" | "onSubmit"> & {
  action: string;
}) {
  const router = useRouter();
  return (
    <form
      {...rest}
      method="get"
      action={action}
      onSubmit={(event) => {
        event.preventDefault();
        const answer = new URLSearchParams();
        for (const [name, value] of new FormData(event.currentTarget))
          if (typeof value === "string") answer.set(name, value);
        router.replace(`${action}?${answer}`);
      }}
    />
  );
}
