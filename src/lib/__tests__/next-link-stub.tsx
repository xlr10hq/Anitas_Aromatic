import React from "react";

export default function Link({
  href,
  children,
  ...props
}: {
  href: string | { pathname?: string };
  children?: React.ReactNode;
}) {
  return React.createElement(
    "a",
    { href: typeof href === "string" ? href : href.pathname ?? "#", ...props },
    children,
  );
}
