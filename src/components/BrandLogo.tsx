import Link from "next/link";

interface BrandLogoProps {
  compact?: boolean;
}

export function BrandLogo({ compact = false }: BrandLogoProps) {
  return (
    <Link
      href="/"
      className="inline-flex items-center gap-2.5 text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent rounded-md"
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-foreground text-white shadow-xs">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4 6.5L12 3L20 6.5V12.5C20 17 16.5 20 12 21.5C7.5 20 4 17 4 12.5V6.5Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M8.5 12L11 14.5L15.75 9.5"
            stroke="#5eead4"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span className="flex items-center gap-2">
        <span className="text-sm font-semibold tracking-tight text-foreground">
          RULEWISE
        </span>
        {!compact && (
          <span className="rounded-full border border-border bg-white px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-muted">
            FLAMSHIFT
          </span>
        )}
      </span>
    </Link>
  );
}
