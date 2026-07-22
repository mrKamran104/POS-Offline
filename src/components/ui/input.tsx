import * as React from "react";
import { Calendar } from "lucide-react";

import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    if (type === "date") {
      return (
        <div className={cn("relative w-full min-w-0 shrink-0", className)}>
          <input
            type="date"
            className={cn(
              "flex h-full w-full min-h-0 rounded-md border border-input bg-background py-1.5 pl-3 pr-9 text-sm shadow-none tabular-nums",
              "placeholder:text-muted-foreground",
              "focus-visible:outline-none focus-visible:border-primary/40 focus-visible:bg-primary/[0.04]",
              "focus-visible:ring-0 focus-visible:ring-offset-0",
              "disabled:cursor-not-allowed disabled:opacity-50",
              "[&::-webkit-calendar-picker-indicator]:absolute",
              "[&::-webkit-calendar-picker-indicator]:inset-y-0",
              "[&::-webkit-calendar-picker-indicator]:right-0",
              "[&::-webkit-calendar-picker-indicator]:m-0",
              "[&::-webkit-calendar-picker-indicator]:h-full",
              "[&::-webkit-calendar-picker-indicator]:w-9",
              "[&::-webkit-calendar-picker-indicator]:cursor-pointer",
              "[&::-webkit-calendar-picker-indicator]:opacity-0",
            )}
            ref={ref}
            {...props}
          />
          <Calendar
            aria-hidden
            className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
        </div>
      );
    }

    return (
      <input
        type={type}
        className={cn(
          "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-none",
          "file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground",
          "placeholder:text-muted-foreground",
          "focus-visible:outline-none focus-visible:border-primary/40 focus-visible:bg-primary/[0.04]",
          "focus-visible:ring-0 focus-visible:ring-offset-0",
          "disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
