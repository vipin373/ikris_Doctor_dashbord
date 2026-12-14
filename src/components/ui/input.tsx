import * as React from "react";
import { cn } from "@/lib/utils";
import { MicButton } from "@/components/voice";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "h-9 w-full rounded-[7px] border border-line bg-[#162848] transition-[border-color,box-shadow] duration-150 px-3 text-[12.5px] text-ink placeholder:text-[#4a607e] focus:border-[#0099e6] focus:outline-none focus:ring-0 disabled:opacity-60",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        "h-9 w-full rounded-[7px] border border-line bg-[#162848] transition-[border-color,box-shadow] duration-150 px-2.5 text-[12.5px] text-ink focus:border-[#0099e6] focus:outline-none focus:ring-0",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  ),
);
Select.displayName = "Select";

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-soft", className)} {...props} />;
}

/** Textarea with a built-in voice-typing microphone (turn off with voice={false}). */
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement> & { voice?: boolean }>(
  ({ className, voice = true, ...props }, ref) => {
    const inner = React.useRef<HTMLTextAreaElement>(null);
    React.useImperativeHandle(ref, () => inner.current as HTMLTextAreaElement);
    const area = (
      <textarea
        ref={inner}
        className={cn(
          "w-full rounded-[7px] border border-line bg-[#162848] transition-[border-color,box-shadow] duration-150 px-3 py-2 text-[12.5px] text-ink focus:border-[#0099e6] focus:outline-none focus:ring-0",
          voice && !props.disabled && "pb-9",
          className,
        )}
        {...props}
      />
    );
    if (!voice || props.disabled) return area;
    return (
      <div className="relative w-full">
        {area}
        <MicButton target={inner} size="xs" className="absolute bottom-2 right-2" />
      </div>
    );
  },
);
Textarea.displayName = "Textarea";
