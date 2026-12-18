import type { ComponentProps } from "react";
import { Boxes } from "./lucide";

export type PluginIconProps = ComponentProps<typeof Boxes>;

export function PluginIcon({
  size = 16,
  strokeWidth = 1.35,
  ...props
}: PluginIconProps): JSX.Element {
  const roundedStrokeWidth =
    typeof strokeWidth === "number" ? Math.max(strokeWidth, 1.35) : 1.35;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      stroke="currentColor"
      fill="none"
      strokeWidth={roundedStrokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M10 22H7Q4 22 3.5 19L2 10Q1.8 8 4 6.4L10 2.5Q12 1 14 2.5L20 6.4Q22.2 8 22 10L20.5 19Q20 22 17 22H15M10 22Q12 22 12 19V18M8.5 12V15a3.5 3.5 0 0 0 7 0V12ZM10 12V9M14 12V9" />
    </svg>
  );
}
