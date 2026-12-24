"use client"

import * as React from "react"
import * as AlertPrimitive from "@radix-ui/react-alert-dialog"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

function Alert({ ...props }: React.ComponentProps<typeof AlertPrimitive.Root>) {
  return <AlertPrimitive.Root data-slot="alert" {...props} />
}

function AlertTrigger({ ...props }: React.ComponentProps<typeof AlertPrimitive.Trigger>) {
  return <AlertPrimitive.Trigger data-slot="alert-trigger" {...props} />
}

function AlertContent({ className, ...props }: React.ComponentProps<typeof AlertPrimitive.Content>) {
  return (
    <AlertPrimitive.Portal>
      <AlertPrimitive.Overlay className="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50" />
      <AlertPrimitive.Content
        data-slot="alert-content"
        className={cn(
          "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border p-6 shadow-menu duration-200 sm:max-w-md",
          className
        )}
        {...props}
      />
    </AlertPrimitive.Portal>
  )
}

function AlertHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-header" className={cn("flex flex-col gap-2 text-center sm:text-start", className)} {...props} />
}

function AlertFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-footer" className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />
}

function AlertTitle({ className, ...props }: React.ComponentProps<typeof AlertPrimitive.Title>) {
  return <AlertPrimitive.Title data-slot="alert-title" className={cn("text-lg font-semibold", className)} {...props} />
}

function AlertDescription({ className, ...props }: React.ComponentProps<typeof AlertPrimitive.Description>) {
  return <AlertPrimitive.Description data-slot="alert-description" className={cn("text-muted-foreground text-sm", className)} {...props} />
}

function AlertAction({ className, ...props }: React.ComponentProps<typeof AlertPrimitive.Action>) {
  return <AlertPrimitive.Action className={cn(buttonVariants(), className)} {...props} />
}

function AlertCancel({ className, ...props }: React.ComponentProps<typeof AlertPrimitive.Cancel>) {
  return <AlertPrimitive.Cancel className={cn(buttonVariants({ variant: "outline" }), className)} {...props} />
}

export {
  Alert,
  AlertTrigger,
  AlertContent,
  AlertHeader,
  AlertFooter,
  AlertTitle,
  AlertDescription,
  AlertAction,
  AlertCancel,
}
