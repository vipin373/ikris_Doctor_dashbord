import * as React from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline";
type Size = "sm" | "md" | "icon";

const variants: Record<Variant, string> = {
  // Amber Glow: reserved for the main action on a screen
  primary: "btn-amber text-white disabled:saturate-50",
  secondary: "bg-[rgba(0,153,230,0.13)] text-[#33b1f0] ring-1 ring-inset ring-[rgba(0,153,230,0.38)] hover:bg-[rgba(0,153,230,0.2)]",
  outline: "border border-line bg-transparent text-ink-muted hover:border-[#253a60] hover:text-ink",
  ghost: "text-ink-soft hover:bg-cream hover:text-ink",
  danger: "bg-[rgba(232,69,69,0.12)] text-[#f07f7f] ring-1 ring-inset ring-[rgba(232,69,69,0.3)] hover:bg-[rgba(232,69,69,0.2)]",
};
const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-xs gap-1.5 rounded-lg",
  md: "h-9 px-4 text-[13px] gap-2 rounded-lg",
  icon: "h-8 w-8 justify-center rounded-lg",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex select-none items-center font-semibold tracking-[-0.005em]",
        "transition-[transform,box-shadow,background-color,border-color,color] duration-250 ease-smooth",
        "active:scale-[0.98] active:duration-100",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-55 disabled:shadow-none",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  ),
);
Button.displayName = "Button";
