"use client"

import * as React from "react"
import { cn, containsArabic } from "@/lib/utils"

// Only free-text fields follow the text's direction and get the Arabic font;
// emails, passwords, numbers etc. stay as they are.
const FREE_TEXT_TYPES = new Set([undefined, "text", "search"])

const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, onChange, dir, ...props }, ref) => {
    const freeText = FREE_TEXT_TYPES.has(type)

    // Controlled fields read their value; uncontrolled ones track what's typed.
    const [typedArabic, setTypedArabic] = React.useState(() =>
      containsArabic(String(props.defaultValue ?? "")),
    )
    const arabic =
      freeText &&
      (props.value !== undefined ? containsArabic(String(props.value)) : typedArabic)

    return (
      <input
        type={type}
        dir={dir ?? (freeText ? "auto" : undefined)}
        className={cn(
          "flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
          arabic && "font-arabic",
          className
        )}
        ref={ref}
        onChange={(e) => {
          if (freeText) setTypedArabic(containsArabic(e.target.value))
          onChange?.(e)
        }}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
