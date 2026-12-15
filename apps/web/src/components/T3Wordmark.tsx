import type { SVGProps } from "react";

/** The Kov mark: one ribbon drawn as `<`, `/` and `>`. */
export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="160 285 704 455" xmlns="http://www.w3.org/2000/svg">
      <polyline
        points="400,325 215,512 380,677 644,347 809,512 624,699"
        fill="none"
        stroke="currentColor"
        strokeWidth="96"
        strokeLinejoin="round"
      />
    </svg>
  );
}
