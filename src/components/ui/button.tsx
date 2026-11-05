import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-[0_8px_22px_-8px_hsl(var(--primary)/0.7),inset_0_1px_0_0_rgb(255_255_255/0.35)] hover:brightness-110 hover:shadow-[0_12px_30px_-8px_hsl(var(--primary)/0.8),inset_0_1px_0_0_rgb(255_255_255/0.35)]",
        destructive:
          "bg-destructive text-white shadow-[0_8px_22px_-8px_hsl(var(--destructive)/0.7),inset_0_1px_0_0_rgb(255_255_255/0.3)] hover:brightness-110 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40",
        outline:
          "border border-white/60 bg-white/45 text-foreground shadow-[inset_0_1px_0_0_rgb(255_255_255/0.8),0_4px_16px_-8px_rgb(15_35_95/0.25)] backdrop-blur-xl hover:bg-white/65 dark:border-white/15 dark:bg-white/10 dark:hover:bg-white/15",
        secondary:
          "border border-white/55 bg-white/50 text-secondary-foreground shadow-[inset_0_1px_0_0_rgb(255_255_255/0.75)] backdrop-blur-xl hover:bg-white/65 dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/15",
        ghost:
          "hover:bg-white/50 hover:text-foreground dark:hover:bg-white/10",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-5 py-2 has-[>svg]:px-4",
        sm: "h-8 gap-1.5 px-3.5 has-[>svg]:px-3",
        lg: "h-12 px-7 text-base has-[>svg]:px-5",
        icon: "size-10",
        "icon-sm": "size-8",
        "icon-lg": "size-12",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
