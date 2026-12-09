"use client"

import * as React from "react"
import { cn, containsArabic } from "@/lib/utils"

const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, onChange, dir = "auto", ...props }, forwardedRef) => {
    const innerRef = React.useRef<HTMLTextAreaElement | null>(null)
    const maxHeight = 350

    // Controlled fields read their value; uncontrolled ones track what's typed.
    const [typedArabic, setTypedArabic] = React.useState(() =>
      containsArabic(String(props.defaultValue ?? "")),
    )
    const arabic =
      props.value !== undefined ? containsArabic(String(props.value)) : typedArabic

    const resize = () => {
      const el = innerRef.current
      if (!el) return
      el.style.height = "auto"
      el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`
      if (el.scrollHeight > maxHeight) {
        el.style.overflowY = "auto"
      } else {
        el.style.overflowY = "hidden"
      }
    }

    // Also on a font switch: the Arabic face has different line metrics.
    React.useEffect(() => {
      resize()
    }, [arabic])

    React.useImperativeHandle(forwardedRef, () => innerRef.current!, [])

    const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      resize()
      setTypedArabic(containsArabic(e.target.value))
      onChange?.(e)
    }

    return (
      <textarea
        ref={innerRef}
        dir={dir}
        className={cn(
          "flex min-h-30 w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground shadow-xs transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 disabled:pointer-events-none disabled:opacity-50 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
          arabic && "font-arabic",
          className,
        )}
        onChange={handleChange}
        {...props}
      />
    );
  }
)
Textarea.displayName = "Textarea"

export { Textarea }
